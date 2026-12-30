// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PopupTarget } from '../../../src/dashboard/types';
import type { SeenFile } from '../../../src/files/types';
import { toSnapshot } from '../../../src/homey/map';
import { OVERVIEW_ID, type HubLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createLooksStore } from '../../../src/storage/looks-store';
import type { TemplateEntry } from '../../../src/templates/types';
import { NOTHING_FREE } from '../../../src/theme/css/free-places';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import { withPicks, type PickChange, type ShapePick } from '../../../src/theme/picks';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { Synced } from '../../../src/ui/app/synced';
import { drawingOf, iconSetState } from '../../../src/ui/icons/active';
import { motionOf } from '../../../src/ui/icons/living/state';
import type { MhFilesPanel } from '../../../src/ui/panels/files-panel';
import { templateName } from '../../../src/ui/model/template-summary';
import type { MhThemePanel } from '../../../src/ui/panels/theme-panel';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { changing, fakeFiles } from '../../helpers/files';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import { fakeTemplates } from '../../helpers/templates';

// The letters, icons and shapes a theme chose, in the whole app: on every screen those of the theme that is shown there, and
// nothing of them left behind; and what the windows about them are given.

/** Fonts as a browser makes them, and the page they stand on. */
class Face {
  constructor(public family: string, readonly bytes: Uint8Array) {}
  load(): Promise<Face> { return Promise.resolve(this); }
}
class Fonts extends EventTarget {
  readonly there = new Set<Face>();
  add(face: Face): void { this.there.add(face); }
  delete(face: Face): void { this.there.delete(face); }
  /** All that fits words would measure the whole page each time a letter came in, and this page has no sizes. */
  override addEventListener(): void {}
}
let fonts: Fonts;
const letters = (): string[] => [...fonts.there].map(({ family }) => family).sort();

beforeAll(loadApp, 60_000);
beforeEach(() => {
  fonts = new Fonts();
  vi.stubGlobal('FontFace', Face);
  Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  document.documentElement.removeAttribute('style');
  window.location.hash = '';
  Reflect.deleteProperty(document, 'fonts');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const pageValue = (name: string): string => document.documentElement.style.getPropertyValue(name);

const svg = (shape: string): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">${shape}</svg>`;
const DRAWN = { kap: svg('<circle cx="5" cy="5" r="4"/>'), tegel: svg('<rect width="10" height="10"/>') };
const bytes = Object.fromEntries(Object.entries({ ...DRAWN, retro: 'retro', uithangbord: 'uithangbord' }).map(([name, text]) => [name, new TextEncoder().encode(text)]));
const ALL: Partial<SeenFile>[] = (['font retro', 'font uithangbord', 'icon kap', 'icon tegel'] as const).map((one) => {
  const [kind, name] = one.split(' ') as ['font' | 'icon', string];
  return { name, kind, bytes: bytes[name]!.length };
});
const house = (files = ALL) => fakeFiles(files, bytes);

const theme = (id: string, name: string, change: PickChange, own: Record<string, string> = {}): ThemeFile =>
  withPicks({ ...BUILT_IN[0]!, format: 2, id: `t-00000000000000${id}`, name, values: { both: own } }, change);
const CUT: ShapePick = { file: 'asset:tegel', room: [10, 11, 12, 13] };
/** With everything there is to choose, and one with something else of all of it. */
const WHOLE = theme('a1', 'Alles', { icons: 'lucide', tileShape: { shape: 'cookie-12' }, iconFile: { icon: 'lightbulb', ref: { file: 'asset:kap', colours: true } } }, { 'font-family': 'asset:retro' });
const OTHER = theme('b2', 'Anders', { icons: 'tabler', tileShape: { shape: 'pill' } }, { 'font-family': 'asset:uithangbord' });
const DRAWING = theme('c3', 'Getekend', { tileShape: CUT, iconOn: { file: 'asset:kap' } });

const A = `tpl-${'a'.repeat(16)}`;
const TEMPLATE: Partial<TemplateEntry> = { id: A, text: '<template name="Strak" for="any"><face size="small wide"><icon file="asset:kap"/><name part="kop"/></face></template>' };
const lamp = (id: string, more: Partial<TileLayout> = {}): TileLayout =>
  tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }, more);
const layoutOf = (own: Partial<TileLayout> = {}): HubLayout => hubLayout([
  overview([ownSection('own:a', [lamp('t-lamp', own), sensorTile('t-heat', 'garden-outside')])]),
  board('d-2', [ownSection('own:b', [lamp('t-there')])], { name: 'Boven' }),
]);

interface Inside { ctx: UiContext; controller: Controller; wall: { restNow(): void; wake(): void }; openPopup(target: PopupTarget): void }
interface Options { files?: ReturnType<typeof fakeFiles>; layout?: HubLayout; more?: Partial<AppEnvironment>; key?: boolean; wall?: boolean }

async function start({ files = house(), layout = layoutOf(), more = {}, key = true, wall = false }: Options = {}) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig(key ? { homeyId: HOMEY_ID, apiKey: 'k' } : null);
  Object.assign(config.stored(), { layouts: { [HOMEY_ID]: layout }, wall: { ...defaultWall(), on: wall } });
  const looksStore = createLooksStore(window.localStorage);
  const kept = looksStore.load();
  looksStore.save({ ...kept, own: { ...kept.own, themes: [WHOLE, OTHER, DRAWING] } });
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: config, looksStore, createRealClient: () => hub, createDemoClient: () => hub, files,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], ...more,
  };
  document.body.append(app);
  windowsSeen(app, 'mh-theme-panel', 'mh-tile-panel', 'mh-files-panel', 'mh-settings-panel');
  await settle(app);
  const inside = app as unknown as Inside;
  const act = async (run: () => unknown) => { run(); await settle(app); };
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const panel = () => deep(app, 'mh-theme-panel') as MhThemePanel;
  const tiles = () => deepAll(app, 'mh-dashboard *').filter((one) => 'spec' in one && one.localName.endsWith('-tile'));
  return {
    app, hub, files, inside, act, send, panel,
    ctx: () => inside.ctx,
    use: (file: { id: string }) => act(() => inside.controller.setDeviceLook({ theme: file.id })),
    /** How often a tile of the page is drawn from now on. */
    drawn: () => { const spies = tiles().map((one) => vi.spyOn(one as unknown as { render(): unknown }, 'render')); return () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0); },
    /** What the page shows of the choices of a theme. */
    shown: () => ({ letters: letters(), icons: drawingOf('lightbulb').line ? 'line' : 'plain', shape: inside.ctx.style?.shape?.name ?? null, own: Object.keys(inside.ctx.style?.iconFiles ?? {}) }),
    openTheme: () => act(() => { app.panel = 'theme'; }),
  };
}
const NOTHING = { letters: [], icons: 'plain', shape: null, own: [] };
const setsHere = () => vi.waitFor(() => { for (const set of ['lucide', 'tabler'] as const) expect([null, 'ready']).toContain(iconSetState(set)); });

describe('icons that move', () => {
  const MOVES = theme('d4', 'Levend', { living: true });
  const moving = () => motionOf('mode_fan') !== null;
  const cameIn = () => vi.waitFor(() => { expect(moving()).toBe(true); });

  test('are those of the theme that is shown or tried out, and of nothing else', async () => {
    const s = await start();
    expect([moving(), s.app.style.getPropertyValue('--own-play')]).toEqual([false, '']);
    await s.act(() => s.inside.controller.saveTheme(MOVES));
    await s.use(MOVES);
    await cameIn();
    await s.openTheme();
    expect(s.panel().picks?.livingIcons).toBe(true);
    await s.send(s.panel(), 'look-preview', { file: OTHER });
    expect(moving()).toBe(false);
    await s.send(s.panel(), 'look-preview', { file: null });
    expect(moving()).toBe(true);
    await s.act(() => s.inside.controller.setDeviceLook({ helder: true }));
    expect(moving()).toBe(false);
    await s.act(() => s.inside.controller.setDeviceLook({ helder: false }));
    expect(moving()).toBe(true);
    s.app.remove();
    expect(moving()).toBe(false);
  });

  test('are not there on the safe page', async () => {
    window.location.hash = '#veilig';
    for (const safe of [true, false]) {
      const s = await start();
      await s.act(() => s.inside.controller.saveTheme(MOVES));
      await s.use(MOVES);
      if (!safe) await cameIn();
      expect(moving()).toBe(!safe);
      s.app.remove();
      window.location.hash = '';
    }
  });
});

describe('the theme that is shown', () => {
  test('brings its icons, letters, shape and own icons to every tile, and leaves nothing of them behind', async () => {
    const s = await start();
    const before = { shown: s.shown(), style: s.ctx().style, box: s.ctx().box, page: document.documentElement.style.cssText, sheets: document.adoptedStyleSheets.length, heard: s.files.heard() };
    expect(before).toMatchObject({ shown: NOTHING, style: { iconFiles: {}, shape: null, ownLetters: false } });
    await s.use(WHOLE);
    await setsHere();
    expect(s.shown()).toEqual({ letters: ['own-retro'], icons: 'line', shape: 'cookie-12', own: ['lightbulb'] });
    expect(s.ctx().style!.ownLetters).toBe(true);
    // a tile is drawn from the inside, and what is measured of it is held apart from that of another shape
    expect([s.ctx().box!.free.tile, s.ctx().box!.cssKey.startsWith('shape-')]).toEqual(['all', true]);
    expect((deep(s.app, 'mh-dashboard') as unknown as { ctx: UiContext }).ctx).toBe(s.ctx());
    await s.use({ id: 'rustig' });
    expect(s.shown()).toEqual(NOTHING);
    expect({ style: s.ctx().style, page: document.documentElement.style.cssText, sheets: document.adoptedStyleSheets.length, heard: s.files.heard() })
      .toEqual({ style: before.style, page: before.page, sheets: before.sheets, heard: before.heard });
    expect([s.ctx().box!.free.tile, s.ctx().box!.cssKey]).toEqual([before.box!.free.tile, '']);
  });

  test('is that of a dashboard with one of its own, of the device under the rest screen, and of what is tried out', async () => {
    const s = await start({ wall: true });
    await s.use(WHOLE);
    await s.act(() => s.inside.controller.setBoardTheme('d-2', OTHER.id));
    await setsHere();
    expect(s.shown()).toMatchObject({ letters: ['own-retro'], shape: 'cookie-12' });
    await s.act(() => s.inside.controller.openBoard('d-2'));
    expect(s.shown()).toMatchObject({ letters: ['own-uithangbord'], shape: 'pill', own: [] });
    await s.act(() => s.inside.wall.restNow());
    expect(s.shown()).toMatchObject({ letters: ['own-retro'], shape: 'cookie-12' });
    await s.act(() => s.inside.wall.wake());
    await s.openTheme();
    await s.send(s.panel(), 'look-preview', { file: OTHER, cssFrom: 'house' });
    expect(s.shown()).toMatchObject({ letters: ['own-uithangbord'], shape: 'pill' });
    await s.send(s.panel(), 'look-preview', { file: null });
    expect(s.shown()).toMatchObject({ letters: ['own-retro'], shape: 'cookie-12' });
  });

  test('is the same for a section with a colour of its own and for a pop-up', async () => {
    const s = await start();
    await s.use(WHOLE);
    await s.act(() => s.inside.controller.setSectionSeed('own:a', '#aa3355'));
    const section = deepAll(s.app, '[data-own-seed]')[0]!;
    expect(Array.from({ length: section.style.length }, (_, at) => section.style.item(at)).filter((name) => /^--(?:font|shape|motion)-/.test(name))).toEqual([]);
    await s.act(() => s.inside.openPopup({ boardId: 'd-2' }));
    expect(deepAll(deep(s.app, 'mh-popup-screen'), '[data-tile-id]').map((tile) => (tile as unknown as { ctx: UiContext }).ctx.style === s.ctx().style)).toEqual([true]);
  });

  test('draws no tile anew when it is put on again, nor when only its set of icons is another one', async () => {
    const s = await start();
    await s.use(WHOLE);
    await setsHere();
    const [style, drawn] = [s.ctx().style, s.drawn()];
    await s.act(() => s.app.requestUpdate());
    await s.act(() => s.inside.controller.saveTheme(JSON.parse(JSON.stringify(WHOLE)) as ThemeFile, 'house'));
    await s.act(() => s.inside.controller.saveTheme(withPicks(WHOLE, { icons: 'tabler' }), 'house'));
    await setsHere();
    expect([drawn(), s.ctx().style === style, iconSetState('tabler')]).toEqual([0, true, 'ready']);
  });
});

describe('nothing of a theme', () => {
  test('is on the safe page, where the step to choose is still there with what the panel says of that page', async () => {
    window.location.hash = '#veilig';
    const s = await start({ layout: layoutOf({ iconFile: { file: 'asset:kap' } }) });
    await s.use(WHOLE);
    const { free, cssKey } = s.ctx().box!;
    expect([s.shown(), s.ctx().style!.plain, free, cssKey, s.files.bytes.mock.calls]).toEqual([NOTHING, true, NOTHING_FREE, '', []]);
    expect(pageValue('--shape-tile')).toBe('');
    await s.openTheme();
    expect(deepAll(s.panel(), '.style-open')).toHaveLength(1);
    expect(deepText(s.panel())).toContain('Veilig geopend');
  });

  test('is there with high contrast on this device, also while one is tried out', async () => {
    const s = await start();
    await s.use(WHOLE);
    await s.act(() => s.inside.controller.setDeviceLook({ helder: true }));
    expect([s.shown(), s.ctx().style!.plain, s.ctx().box!.cssKey]).toEqual([NOTHING, true, '']);
    await s.openTheme();
    await s.send(s.panel(), 'look-preview', { file: OTHER, cssFrom: 'house' });
    expect(s.shown()).toEqual(NOTHING);
    await s.act(() => s.inside.controller.setDeviceLook({ helder: false }));
    expect(s.shown()).toMatchObject({ letters: ['own-uithangbord'], shape: 'pill' });
  });

  test('stays on the page once the key is refused, nor once the app is taken off it; put back it is all there again', async () => {
    const s = await start();
    await s.use(WHOLE);
    s.app.remove();
    expect([letters(), drawingOf('lightbulb').line, pageValue('--shape-tile')]).toEqual([[], false, '']);
    document.body.append(s.app);
    await settle(s.app);
    expect(s.shown()).toMatchObject({ letters: ['own-retro'], shape: 'cookie-12' });
    await s.act(() => { void s.inside.controller.disconnect(); });
    expect(s.app.state.phase).toBe('connect');
    expect([s.shown(), s.ctx().style!.plain, pageValue('--shape-tile')]).toEqual([NOTHING, true, '']);
  });
});

describe('a file', () => {
  test('that comes in later, is replaced or thrown away is followed without a new page; without it all is as it was', async () => {
    const s = await start({ files: house([]) });
    await s.use(DRAWING);
    expect([s.ctx().style!.shape, s.ctx().box!.cssKey]).toEqual([null, '']);
    await s.act(() => s.files.put(ALL));
    const { mask } = s.ctx().style!.shape!;
    expect([mask !== null, s.ctx().style!.iconShape?.on !== null, s.ctx().box!.free.tile]).toEqual([true, true, 'all']);
    await s.use(WHOLE);
    const [before] = [...fonts.there];
    await s.act(() => s.files.put([{ name: 'retro', kind: 'font', id: 'f'.repeat(32) }, ...ALL.slice(1)]));
    expect([letters(), [...fonts.there][0] === before]).toEqual([['own-retro'], false]);
    await s.act(() => s.files.put(ALL.slice(1)));
    expect(letters()).toEqual([]);
  });

  test('comes from the page itself with only a key and in the example house, and from the hub on a phone that is away', async () => {
    const own = await start();
    await own.use(WHOLE);
    expect(own.files.bytes).toHaveBeenCalled();
    own.app.remove();
    const demo = await start({ key: false });
    await demo.send(deep(demo.app, 'mh-connect-screen'), 'demo', { which: 'house' });
    await demo.use(WHOLE);
    expect([demo.app.state.phase, demo.ctx().files!.source.demo, letters()]).toEqual(['demo', true, ['own-retro']]);
    demo.app.remove();
    const synced = {
      configStore: null, mayArrange: () => true, knownRole: () => 'use', widgets: { list: () => [], from: () => null, faces: () => ({}), change: async () => 'refused', subscribe: () => () => {} },
      sendLooks: () => {}, onLooks: () => {}, onLooksRefused: () => {}, onLooksTooBig: () => {}, onConflict: () => {}, onUnsaved: () => {}, onUnpaired: () => {}, onRefused: () => {},
      mismatch: () => null, up: () => true, unpair: async () => {}, flush: () => {}, link: { on: () => () => {}, rest: () => {} }, homeyId: HOMEY_ID,
      can: () => [], onCan: () => () => {}, appPage: () => null, appRow: async () => undefined, appApi: async () => ({ status: 200, body: 1 }), live: () => ({ changed: () => {}, stop: () => {} }),
      readCalendar: async () => null, readPeople: async () => [],
    } as unknown as Synced;
    const files = house();
    files.say({ where: 'door', mayChange: false });
    const away = await start({ files, more: { synced } });
    await away.act(() => away.inside.controller.adoptHubLooks({ version: 1, revision: 1, rescue: 0, themes: [WHOLE], boards: {}, house: { theme: WHOLE.id, seed: null, mode: 'auto' } } as never));
    expect([away.app.state.look.role, letters(), files.bytes.mock.calls.length > 0]).toEqual(['use', ['own-retro'], true]);
  });
});

describe('what the windows are given', () => {
  test('the theme panel has the step for letters, icons and shapes, with the icons that tiles show', async () => {
    const s = await start();
    expect(s.panel().picks).toEqual({});
    await s.openTheme();
    const { picks } = s.panel();
    expect(picks!.iconsInUse!.map(({ icon }) => icon)).toContain('lightbulb');
    await s.act(() => s.app.requestUpdate());
    expect(s.panel().picks).toBe(picks);
  });

  test('its pages about templates know on how many tiles each is and which kinds there are, and hear of every change', async () => {
    const library = fakeTemplates([TEMPLATE]);
    const s = await start({ layout: layoutOf({ template: { use: A } }), more: { templates: library } });
    expect(s.panel().templates).toBeUndefined();
    await s.openTheme();
    expect(deepAll(s.panel(), '.templates-open')).toHaveLength(1);
    const given = () => s.panel().templates!;
    const first = given();
    expect([given().uses()!.get(A), [...given().used()].sort(), given().slots, given().editor]).toEqual([1, ['light', 'sensor'], {}, true]);
    await s.act(() => s.app.requestUpdate());
    expect(given()).toBe(first);
    await s.act(() => library.put([TEMPLATE, { id: `tpl-${'b'.repeat(16)}`, text: TEMPLATE.text! }]));
    expect(given()).not.toBe(first);
    // the devices of a theme go into the layout, and come back with it
    const edit = { type: 'set-theme-slots', themeId: OTHER.id, slots: { klok: { deviceId: 'garden-outside', capabilityId: 'measure_temperature' } } };
    await s.send(s.panel(), 'theme-slots', { edit });
    expect(given().slots).toEqual({ [OTHER.id]: edit.slots });
    // and what this device allows the CSS of somebody else is noted here
    expect(given().cssAllowed!(A, 'x { color: red }')).toBe(false);
    await s.send(s.panel(), 'template-css', { id: A, css: 'x { color: red }', on: true });
    expect(given().cssAllowed!(A, 'x { color: red }')).toBe(true);
  });

  test('a tile can have an icon of its own out of the files', async () => {
    const s = await start();
    await s.act(() => s.inside.controller.setEditing(true));
    await s.send(deep(s.app, 'mh-dashboard'), 'open-tile', { tileId: 't-lamp' });
    const panel = deep(s.app, 'mh-tile-panel') as MhTilePanel;
    expect([panel.ownIcons, panel.files]).toEqual([true, s.ctx().files]);
    await s.send(panel, 'set-tile', { patch: { iconFile: { file: 'asset:kap' } } });
    expect(deepAll(s.app, 'mh-light-tile').length).toBeGreaterThan(0);
    expect(s.app.state.layout.dashboards[0]!.sections![0]!.tiles[0]!.iconFile).toEqual({ file: 'asset:kap' });
  });

  test('a file that a tile has as its icon, or that only a template names, is in use; a new name goes into both of them', async () => {
    const files = changing(house());
    const library = fakeTemplates([TEMPLATE]);
    const s = await start({ files, layout: layoutOf({ iconFile: { file: 'asset:kap' } }), more: { templates: library } });
    await s.act(() => s.app.dispatchEvent(new CustomEvent('open-files', { detail: { start: 'list' } })));
    const panel = deep(s.app, 'mh-files-panel') as MhFilesPanel;
    const uses = () => panel.found!.filter(({ ref }) => ref.endsWith('kap') || ref.endsWith('nieuw')).map(({ use }) => use.what).sort();
    expect(uses()).toEqual(['template', 'theme', 'theme', 'tile']);
    expect(panel.templates).toBe(library.list().items);
    await s.act(() => files.change([{ do: 'rename', name: 'kap', to: 'nieuw' }]));
    const done = vi.fn();
    await s.send(panel, 'use-name', { name: 'nieuw', done });
    expect(s.app.state.layout.dashboards[0]!.sections![0]!.tiles[0]!.iconFile).toEqual({ file: 'asset:nieuw' });
    const [entry] = library.list().items;
    expect([entry!.text.includes('asset:nieuw'), entry!.text.includes('asset:kap'), templateName(entry!.text, s.ctx().t)]).toEqual([true, false, 'Strak']);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0]![0]).toEqual(expect.arrayContaining(['Alles', 'Getekend', expect.stringContaining('Strak')]));
    // for the dashboards it was one step
    await s.act(() => s.inside.controller.undo());
    expect(s.app.state.layout.dashboards[0]!.sections![0]!.tiles[0]!.iconFile).toEqual({ file: 'asset:kap' });
  });

  test('a layout that is taken in says which icons are missing as well', async () => {
    const s = await start({ layout: layoutOf({ iconFile: { file: 'asset:weg' } }) });
    const { text } = s.inside.controller.exportLayout(new Date())!;
    await s.act(() => { s.app.panel = 'settings'; });
    await s.send(deep(s.app, 'mh-settings-panel'), 'import', { name: 'indeling.json', text });
    await s.act(() => (s.app as unknown as { question: { run(): void } }).question.run());
    expect(deepText(deep(s.app, 'mh-snackbar'))).toContain('1 eigen icoon ontbreekt in Bestanden.');
    expect(s.app.state.boardId).toBe(OVERVIEW_ID);
  });
});
