// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import type { PopupTarget } from '../../../src/dashboard/types';
import { toSnapshot } from '../../../src/homey/map';
import type { LayoutEdit } from '../../../src/layout/edit';
import { OVERVIEW_ID, type HubLayout, type TileLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { createLooksStore } from '../../../src/storage/looks-store';
import { createLocalTemplates, TEMPLATES_KEY } from '../../../src/storage/templates-store';
import type { TemplateLibrary, TemplatesContext, TemplatesWhy } from '../../../src/templates/source';
import { TEMPLATE_LIMITS, type TemplateEntry, type TemplateKinds, type ThemeTemplates } from '../../../src/templates/types';
import { BUILT_IN, type ThemeFile } from '../../../src/theme/look';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Controller } from '../../../src/ui/app/controller';
import type { Synced } from '../../../src/ui/app/synced';
import { OWN_PLAY } from '../../../src/ui/own-play';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import type { MhTemplateEditor } from '../../../src/ui/panels/template-editor';
import type { OpenTemplate } from '../../../src/ui/panels/templates-library';
import type { MhTileLook } from '../../../src/ui/panels/tile-look';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';
import { fakeTemplates } from '../../helpers/templates';

// The templates of the house in the whole app: every tile is drawn with what was chosen for it, on the page, in a pop-up and in
// the example house; and a tile lets go of a template that was thrown away with the next change of it, and not sooner.

const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => media);
  vi.stubGlobal('scrollTo', () => {});
  window.localStorage.clear();
  window.sessionStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  document.adoptedStyleSheets = [];
  window.location.hash = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const [A, B, GONE] = ['a', 'b', 'c'].map((letter) => `tpl-${letter.repeat(16)}`) as [string, string, string];
const text = (name: string, css = ''): string => `<template name="${name}" for="any"><face size="small wide"><name part="kop"/></face>${css && `<css>${css}</css>`}</template>`;
const MOVES = '@keyframes op { to { opacity: 0.5 } } ::part(kop) { animation: op 2s infinite }';
const ITEMS: Partial<TemplateEntry>[] = [{ id: A, text: text('Strak') }, { id: B, text: text('Rond') }];
const line = (kinds: TemplateKinds): ThemeTemplates => ({ kinds, items: [], files: [] });
const theme = (id: string, name: string): ThemeFile => ({ ...BUILT_IN[0]!, id, name });
const LAMP_ICON = { file: 'asset:lampje' };
const [DUSK, DAWN] = [theme('t-schemerschemer01', 'Schemer'), theme('t-ochtendochtend01', 'Ochtend')];

const lamp = (id: string, more: Partial<TileLayout> = {}): TileLayout =>
  tileLayout({ kind: 'light', id, deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }, more);
const heat = (id: string, more: Partial<TileLayout> = {}): TileLayout => sensorTile(id, 'garden-outside', 'measure_temperature', more);
/** On the page a lamp with a template of its own, one as the theme says and a sensor; more of it on another dashboard. */
const house = (own: Partial<TileLayout> = { template: { use: A } }): HubLayout => hubLayout([
  overview([ownSection('own:a', [lamp('t-own', own), lamp('t-lamp'), heat('t-heat')])]),
  board('d-2', [ownSection('own:b', [lamp('t-there')])], { name: 'Boven' }),
]);

interface Inside {
  ctx: UiContext;
  controller: Controller;
  openPopup(target: PopupTarget): void;
}
interface Options { library?: TemplateLibrary | null; layout?: HubLayout; themes?: ThemeFile[]; more?: Partial<AppEnvironment>; key?: boolean }

async function start({ library = fakeTemplates(ITEMS), layout = house(), themes = [DUSK, DAWN], more = {}, key = true }: Options = {}) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig(key ? { homeyId: HOMEY_ID, apiKey: 'k' } : null);
  config.stored().layouts = { [HOMEY_ID]: layout };
  const app = document.createElement('mh-app') as MhApp;
  const looksStore = createLooksStore(window.localStorage);
  const kept = looksStore.load();
  looksStore.save({ ...kept, own: { ...kept.own, themes } });
  app.environment = {
    configStore: config, looksStore, createRealClient: () => hub, createDemoClient: () => hub, ...(library ? { templates: library } : {}),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], ...more,
  };
  document.body.append(app);
  windowsSeen(app, 'mh-tile-panel', 'mh-theme-panel', 'mh-settings-panel');
  await settle(app);
  const inside = app as unknown as Inside;
  const templates = (): TemplatesContext => inside.ctx.templates!;
  const tile = (id: string) => deepAll(app, '*').find((one) => (one as unknown as { spec?: { id?: string } }).spec?.id === id && one.localName.endsWith('-tile')) as HTMLElement;
  const stored = (id: string): TileLayout => app.state.layout.dashboards.flatMap(({ sections }) => sections ?? []).flatMap(({ tiles }) => tiles).find((one) => one.id === id)!;
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  return {
    app, inside, templates, config, stored, send, tile,
    /** The name of the template that draws a tile of the page, or why none does. */
    drawn: (id: string): string => {
      const { spec, device } = tile(id) as unknown as { spec: Parameters<TemplatesContext['choose']>[0]; device?: Parameters<TemplatesContext['choose']>[1] };
      const chosen = templates().choose(spec, device ?? inside.ctx.store.getDevice('deviceId' in spec ? spec.deviceId : ''));
      // the tile itself and what the page would say of it are of one mind
      expect(tile(id).hasAttribute('templated')).toBe(chosen.prepared !== null);
      return chosen.prepared ? chosen.prepared.template.name : chosen.why;
    },
    act: async (run: () => unknown) => { run(); await settle(app); },
    /** The panel with the settings of a tile of the open dashboard. */
    settings: async (id: string): Promise<MhTilePanel> => {
      inside.controller.setEditing(true);
      await settle(app);
      await send(deep(app, 'mh-dashboard'), 'open-tile', { tileId: id });
      return deep(app, 'mh-tile-panel') as MhTilePanel;
    },
    /** A change of a tile through its settings. */
    set: async (id: string, patch: object) => {
      const panel = deep(app, 'mh-tile-panel') as MhTilePanel;
      expect(panel.tile?.id).toBe(id);
      await send(panel, 'set-tile', { patch });
    },
    edit: async (edit: LayoutEdit) => { await send(deep(app, 'mh-dashboard'), 'layout-edit', { edit }); },
  };
}

describe('what is drawn', () => {
  test('a template of a tile of its own, and that which the theme chooses for a kind; another number only when something is different for this page', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library });
    expect(['t-own', 't-lamp', 't-heat'].map(s.drawn)).toEqual(['Strak', 'none', 'none']);
    const { version } = s.templates();
    // a value of a device, another panel, and a template that nothing here has
    await s.act(() => { s.app.panel = 'settings'; });
    await s.act(() => library.put([...ITEMS, { id: GONE, text: text('Nergens') }]));
    expect(s.templates().version).toBe(version);
    await s.act(() => library.put(ITEMS, { rustig: line({ light: B }) }));
    expect(s.templates().version).toBe(version + 1);
    expect(['t-own', 't-lamp', 't-heat'].map(s.drawn)).toEqual(['Strak', 'Rond', 'none']);
    // changed on another device: here at once
    await s.act(() => library.put([{ id: A, text: text('Strakker'), rev: 2 }, ITEMS[1]!], { rustig: line({ light: B }) }));
    expect(['t-own', 't-lamp'].map(s.drawn)).toEqual(['Strakker', 'Rond']);
    expect(s.templates().version).toBe(version + 2);
  });

  test('the theme of the open dashboard chooses for each kind, and one that is tried out brings what it chooses', async () => {
    const library = fakeTemplates(ITEMS, { [DUSK.id]: line({ light: B }), [DAWN.id]: line({ sensor: A }) });
    const s = await start({ library });
    expect(['t-lamp', 't-heat'].map(s.drawn)).toEqual(['none', 'none']);
    await s.act(() => s.inside.controller.setBoardTheme('d-2', DUSK.id));
    expect(s.drawn('t-lamp')).toBe('none');
    await s.act(() => s.inside.controller.openBoard('d-2'));
    expect(s.drawn('t-there')).toBe('Rond');
    await s.act(() => s.inside.controller.openBoard(OVERVIEW_ID));
    expect(s.drawn('t-lamp')).toBe('none');
    await s.act(() => { s.app.panel = 'theme'; });
    await s.send(deep(s.app, 'mh-theme-panel'), 'look-preview', { file: DAWN });
    expect(['t-lamp', 't-heat'].map(s.drawn)).toEqual(['none', 'Strak']);
    await s.send(deep(s.app, 'mh-theme-panel'), 'look-preview', { file: null });
    expect(['t-lamp', 't-heat'].map(s.drawn)).toEqual(['none', 'none']);
  });

  test('the safe page has no template anywhere, and still shows the library', async () => {
    window.location.hash = '#veilig';
    const library = fakeTemplates(ITEMS, { rustig: line({ any: B }) });
    const s = await start({ library });
    expect(['t-own', 't-lamp', 't-heat'].map(s.drawn)).toEqual(['safe', 'safe', 'safe']);
    const panel = await s.settings('t-own');
    expect(panel.library!.list().items.map(({ id }) => id)).toEqual([A, B]);
  });

  test('high contrast on this device has none either, until it is off', async () => {
    const s = await start();
    await s.act(() => s.inside.controller.setDeviceLook({ helder: true }));
    expect(s.drawn('t-own')).toBe('contrast');
    await s.act(() => s.inside.controller.setDeviceLook({ helder: false }));
    expect(s.drawn('t-own')).toBe('Strak');
  });

  test('all of them stand still while the house has them paused', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library });
    await s.act(() => library.put(ITEMS, {}, true));
    expect(s.drawn('t-own')).toBe('paused');
    await s.act(() => library.put(ITEMS));
    expect(s.drawn('t-own')).toBe('Strak');
  });

  test('what moves in the CSS of one stands still with the rest', async () => {
    const library = fakeTemplates([{ id: A, text: text('Strak', MOVES) }]);
    const s = await start({ library });
    expect(s.app.style.getPropertyValue(OWN_PLAY)).toBe('');
    await s.act(() => { deep(s.app, 'mh-settings-panel').dispatchEvent(new CustomEvent('calm', { detail: { on: true } })); });
    expect(s.app.style.getPropertyValue(OWN_PLAY)).toBe('paused');
    // nothing is left that can move
    await s.act(() => library.put([{ ...ITEMS[0]!, rev: 2 }]));
    expect(s.app.style.getPropertyValue(OWN_PLAY)).toBe('');
  });

  test('a dashboard and the pop-up over it have twelve charts and twelve photos between them', async () => {
    const s = await start();
    const room = () => s.templates().room;
    const before = room();
    const seats = Array.from({ length: TEMPLATE_LIMITS.shownCharts }, () => room().chart(() => {}));
    const photos = Array.from({ length: TEMPLATE_LIMITS.shownImages }, (_, at) => room().photo(`foto-${at}`, () => {}));
    await s.act(() => s.inside.openPopup({ boardId: 'd-2' }));
    const above = (deep(s.app, 'mh-popup-screen') as unknown as { ctx: UiContext }).ctx.templates!.room;
    expect([above === before, deepAll(deep(s.app, 'mh-popup-screen'), 'mh-light-tile').length]).toEqual([true, 1]);
    const [came, photo] = [vi.fn(), vi.fn()];
    expect([above.chart(came).has(), above.photo('nog-een', photo).has(), above.photo('foto-0', photo).has()]).toEqual([false, false, true]);
    seats[0]!.leave();
    photos[1]!.leave();
    expect([came, photo].map((told) => told.mock.calls.length)).toEqual([1, 1]);
  });
});

describe('a template that was thrown away', () => {
  test('leaves the tile with the next change of that tile, once; moving it, or another size on a phone, leaves it there', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library });
    await s.settings('t-own');
    await library.change([{ remove: A }]);
    await settle(s.app);
    expect([s.drawn('t-own'), s.stored('t-own').template]).toEqual(['gone', { use: A }]);
    await s.edit({ type: 'move-tile', dashboardId: OVERVIEW_ID, tileId: 't-own', toSectionId: 'own:a', index: 1 });
    await s.edit({ type: 'set-phone-size', dashboardId: OVERVIEW_ID, tileId: 't-own', size: 'wide' });
    expect(s.stored('t-own').template).toEqual({ use: A });
    await s.set('t-own', { label: 'Leeslamp' });
    expect([s.stored('t-own').template, s.stored('t-own').label, s.drawn('t-own')]).toEqual([undefined, 'Leeslamp', 'none']);
    // it was one step: undone, the tile has both of before again, and with the template back all is as it was
    await s.act(() => s.inside.controller.undo());
    expect([s.stored('t-own').template, s.stored('t-own').label]).toEqual([{ use: A }, null]);
    await library.change([{ restore: { id: A, text: text('Strak') } }]);
    await settle(s.app);
    expect(s.drawn('t-own')).toBe('Strak');
    await s.set('t-own', { label: 'Leeslamp' });
    expect(s.stored('t-own').template).toEqual({ use: A });
  });

  test.each<[string, TemplatesWhy, 'silent'?]>([['are not here yet', 'wait'], ['ask for a newer app on the hub', 'update'], ['are not given to this page', 'none'], ['come through a door that does not answer', 'wait', 'silent']])('is not known while the templates %s: the tile keeps it, whatever is changed', async (_why, why, silent) => {
    const library = fakeTemplates(ITEMS);
    library.say({ why, ...(silent ? { where: 'away' } : {}) });
    if (silent) library.change.mockImplementation(() => new Promise(() => {}));
    const s = await start({ library });
    await s.act(() => { library.put([]); library.say({ why }); });
    await s.settings('t-own');
    for (const patch of [{ label: 'Leeslamp' }, { size: 'single' }, { icon: 'lightbulb' }]) await s.set('t-own', patch);
    expect([s.stored('t-own').label, s.stored('t-own').template]).toEqual(['Leeslamp', { use: A }]);
  });

  test('says nothing of a widget in the place of one, nor of an own icon', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library, layout: house({ template: { use: 'widget:ring' }, iconFile: LAMP_ICON }) });
    await s.settings('t-own');
    await s.act(() => library.put([]));
    await s.set('t-own', { label: 'Leeslamp' });
    expect([s.stored('t-own').label, s.stored('t-own').template, s.stored('t-own').iconFile]).toEqual(['Leeslamp', { use: 'widget:ring' }, LAMP_ICON]);
  });
});

describe('the settings of a tile', () => {
  const look = (s: { app: MhApp }) => deep(deep(s.app, 'mh-tile-panel'), 'mh-tile-look') as MhTileLook;

  test('say what it is drawn with and let another be chosen, which every screen draws at once', async () => {
    const s = await start();
    const panel = await s.settings('t-own');
    expect(panel.library!.list().items).toHaveLength(2);
    expect(deepText(look(s))).toContain('Strak');
    expect(deepAll(look(s), '.edit')).toEqual([]);
    await s.set('t-own', { template: { use: B } });
    expect([s.stored('t-own').template, s.drawn('t-own')]).toEqual([{ use: B }, 'Rond']);
    expect(deepText(look(s))).toContain('Rond');
  });

  test('say something else as soon as only the theme is another one', async () => {
    const s = await start({ library: fakeTemplates(ITEMS, { [DUSK.id]: line({ light: B }), [DAWN.id]: line({ light: A }) }) });
    await s.settings('t-lamp');
    await s.act(() => s.inside.controller.setBoardTheme(OVERVIEW_ID, DUSK.id));
    expect(deepText(look(s))).toContain('Rond');
    await s.act(() => s.inside.controller.setBoardTheme(OVERVIEW_ID, DAWN.id));
    expect(deepText(look(s))).toContain('Strak');
  });
});

describe('where the templates come from', () => {
  test('a page without the app on a hub keeps them itself, hears of another window, and throws away what a theme chose with that theme', async () => {
    const local = createLocalTemplates(window.localStorage);
    await local.change([{ save: { id: A, text: text('Strak') } }]);
    const s = await start({ library: null });
    expect(s.drawn('t-own')).toBe('Strak');
    await local.change([{ save: { id: A, text: text('Van hiernaast') } }, { kinds: { theme: DUSK.id, kinds: { light: A } } }]);
    window.dispatchEvent(Object.assign(new Event('storage'), { key: TEMPLATES_KEY }));
    await settle(s.app);
    expect(s.drawn('t-own')).toBe('Van hiernaast');
    const panel = deep(s.app, 'mh-tile-panel') as MhTilePanel;
    expect(Object.keys(panel.library!.list().themes)).toEqual([DUSK.id]);
    await s.act(() => { s.app.panel = 'theme'; });
    await s.send(deep(s.app, 'mh-theme-panel'), 'look-remove', { id: DUSK.id });
    expect(panel.library!.list().themes).toEqual({});
    local.stop?.();
  });

  test('a paired page has those of the hub, and after the pairing is over they are gone while the tiles keep what they name', async () => {
    const library = fakeTemplates(ITEMS);
    library.say({ where: 'away' });
    const synced = {
      templates: library, configStore: null, mayArrange: () => true, knownRole: () => 'edit', widgets: { list: () => [], from: () => null, faces: () => ({}), change: async () => 'refused', subscribe: () => () => {} },
      sendLooks: () => {}, onLooks: () => {}, onLooksRefused: () => {}, onLooksTooBig: () => {}, onConflict: () => {}, onUnsaved: () => {}, onUnpaired: () => {}, onRefused: () => {},
      mismatch: () => null, up: () => true, unpair: async () => {}, flush: () => {}, link: { on: () => () => {}, rest: () => {} }, homeyId: HOMEY_ID,
      can: () => [], onCan: () => () => {}, appPage: () => null, appRow: async () => undefined, appApi: async () => ({ status: 200, body: 1 }), live: () => ({ changed: () => {}, stop: () => {} }),
      readCalendar: async () => null, readPeople: async () => [],
    } as unknown as Synced;
    const s = await start({ library: null, more: { synced } });
    expect(s.drawn('t-own')).toBe('Strak');
    await s.act(() => { library.put([]); library.say({ why: 'none' }); });
    expect([s.drawn('t-own'), s.stored('t-own').template]).toEqual(['gone', { use: A }]);
    await s.settings('t-own');
    await s.set('t-own', { label: 'Leeslamp' });
    expect(s.stored('t-own').template).toEqual({ use: A });
  });

  test('the example house has those of this browser to try everything with, and keeps nothing of it', async () => {
    const own = createLocalTemplates(window.localStorage);
    await own.change([{ save: { id: A, text: text('Van hier') } }]);
    own.stop?.();
    const s = await start({ library: fakeTemplates(ITEMS), key: false });
    await s.send(deep(s.app, 'mh-connect-screen'), 'demo', { which: 'house' });
    expect(s.app.state.phase).toBe('demo');
    windowsSeen(s.app, 'mh-tile-panel');
    await settle(s.app);
    const { library } = deep(s.app, 'mh-tile-panel') as MhTilePanel;
    expect([library!.where(), library!.list().items.map((entry) => entry.text)]).toEqual(['demo', [text('Van hier')]]);
    expect(await library!.change([{ save: { id: B, text: text('Rond') } }])).toEqual({ ok: true });
    await s.act(() => s.inside.controller.leaveDemo());
    expect([library!.where(), JSON.parse(window.localStorage.getItem(TEMPLATES_KEY)!).items.length]).toEqual(['house', 1]);
  });

  test('an app that left the page hears nothing of them any more, and all of it once it is back', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library });
    expect(library.heard()).toBe(1);
    s.app.remove();
    expect(library.heard()).toBe(0);
    library.put([{ id: A, text: text('Later'), rev: 2 }]);
    document.body.append(s.app);
    await settle(s.app);
    expect([library.heard(), s.drawn('t-own')]).toEqual([1, 'Later']);
  });
});

describe('the window in which a template is written', () => {
  const NEW = 'tpl-dddddddddddddddd';
  const editor = (s: { app: MhApp }) => deep(s.app, 'mh-template-editor') as MhTemplateEditor;
  const isOpen = (s: { app: MhApp }): boolean => (deepAll(s.app, 'mh-template-editor')[0] as MhTemplateEditor | undefined)?.open === true;
  const asks = (s: { app: MhApp }): boolean => (deepAll(editor(s), 'mh-dialog').at(-1) as HTMLElement & { open: boolean }).open;
  const frame = () => new Promise((r) => { requestAnimationFrame(r); });
  type Started = Awaited<ReturnType<typeof start>>;
  /** It is opened the way the library does, which stays open under it. */
  const open = async (s: Started, what: OpenTemplate = { id: A, text: text('Strak') }): Promise<MhTemplateEditor> => {
    if (s.app.panel !== 'theme') await s.act(() => { s.app.panel = 'theme'; });
    await s.send(deep(s.app, 'mh-theme-panel'), 'template-edit', what);
    await settle(s.app);
    expect(isOpen(s)).toBe(true);
    return editor(s);
  };
  const inner = (s: Started) => editor(s) as unknown as { editor: { rename(name: string): void } };
  /** A change as somebody makes one in it. */
  const write = async (s: Started, name = 'Anders') => {
    inner(s).editor.rename(name);
    await settle(s.app);
    await frame();
    await settle(s.app);
  };
  const answer = async (s: Started, yes: boolean) => {
    (deepAll(editor(s), 'mh-dialog mh-button[slot="actions"]').at(yes ? -1 : -2) as HTMLElement).click();
    await settle(s.app);
  };

  test('comes over the library, gets what it asks for, and leaves the library as it was', async () => {
    const s = await start();
    expect(deepAll(s.app, 'mh-template-editor')).toEqual([]);
    const window = await open(s);
    expect((deep(s.app, 'mh-theme-panel') as unknown as { templates: { editor?: boolean } }).templates.editor).toBe(true);
    expect([window.opened, window.tiles, window.useOnly]).toEqual([{ id: A, text: text('Strak') }, 1, false]);
    expect(window.library.list().items.map(({ id }) => id)).toEqual([A, B]);
    expect(window.look).toMatchObject({ mode: expect.stringMatching(/light|dark/), seed: expect.any(String) });
    // what is written is judged on the tiles beside it, which nothing dims
    const dims = () => [!deep(s.app, 'mh-theme-panel').hasAttribute('trying'), !deep(s.app, 'mh-tile-panel').hasAttribute('data-clear')];
    expect(dims()).toEqual([false, false]);
    // and nothing of the library is over them either
    const under = () => ['mh-theme-panel', 'mh-tile-panel'].map((name) => deep(s.app, name).hasAttribute('data-under'));
    expect(under()).toEqual([true, true]);
    // the same things as long as nothing of them is another
    const { look, opened } = window;
    await s.act(() => s.app.requestUpdate());
    expect([window.look === look, window.opened === opened]).toEqual([true, true]);
    await s.send(window, 'close');
    expect([isOpen(s), s.app.panel]).toEqual([false, 'theme']);
    expect(dims()).toEqual([true, true]);
    expect(under()).toEqual([false, false]);
  });

  test('opens from the settings of a tile, with its device as the example, and leads back there', async () => {
    const s = await start();
    const panel = await s.settings('t-own');
    await s.send(deep(panel, 'mh-tile-look'), 'pick-look');
    (deep(deep(panel, 'mh-tile-look'), '.edit') as HTMLElement).click();
    await settle(s.app);
    expect(editor(s).opened).toMatchObject({ id: A, deviceId: 'living-ceiling' });
    await s.send(editor(s), 'close');
    expect([isOpen(s), panel.open]).toEqual([false, true]);
  });

  test('the tiles follow what is written, at most once for each picture, and are what they were when it closes; nothing is kept', async () => {
    const library = fakeTemplates(ITEMS);
    const s = await start({ library });
    await open(s);
    const { version } = s.templates();
    for (const name of ['An', 'And', 'Ander']) inner(s).editor.rename(name);
    await settle(s.app);
    await frame();
    await settle(s.app);
    expect([s.drawn('t-own'), s.drawn('t-lamp'), s.templates().version]).toEqual(['Ander', 'none', version + 1]);
    await write(s);
    expect(s.drawn('t-own')).toBe('Anders');
    // tapped away: it asks, and then the tiles are as they are kept
    (deepAll(editor(s), 'mh-sheet')[0] as HTMLElement).dispatchEvent(new CustomEvent('close', { bubbles: true, composed: true }));
    await settle(s.app);
    expect([asks(s), isOpen(s)]).toEqual([true, true]);
    await answer(s, true);
    expect([isOpen(s), s.drawn('t-own'), library.change.mock.calls.length]).toEqual([false, 'Strak', 0]);
  });

  test('another one is only opened once what was changed may go', async () => {
    const s = await start();
    await open(s);
    await write(s);
    await s.send(deep(s.app, 'mh-theme-panel'), 'template-edit', { id: B, text: text('Rond') });
    expect([asks(s), editor(s).opened!.id]).toEqual([true, A]);
    await answer(s, false);
    expect([asks(s), editor(s).opened!.id, s.drawn('t-own')]).toEqual([false, A, 'Anders']);
    await s.send(deep(s.app, 'mh-theme-panel'), 'template-edit', { id: B, text: text('Rond') });
    await answer(s, true);
    expect([isOpen(s), editor(s).opened!.id, s.drawn('t-own')]).toEqual([true, B, 'Strak']);
  });

  test('what the page itself goes on with asks first', async () => {
    const s = await start();
    await open(s);
    await write(s);
    const next = vi.fn();
    const page = s.app as unknown as { afterPopups(next: () => void): void; reloadPage(): void };
    await s.act(() => page.afterPopups(next));
    expect([asks(s), next.mock.calls.length]).toEqual([true, 0]);
    await answer(s, false);
    expect([isOpen(s), next.mock.calls.length]).toEqual([true, 0]);
    const reload = vi.spyOn(window.location, 'reload').mockImplementation(() => {});
    await s.act(() => page.reloadPage());
    expect([asks(s), reload.mock.calls.length]).toEqual([true, 0]);
    await answer(s, true);
    expect([isOpen(s), reload.mock.calls.length]).toEqual([false, 1]);
    // without a change nothing is asked
    await open(s);
    await s.act(() => page.afterPopups(next));
    expect([isOpen(s), next.mock.calls.length]).toEqual([false, 1]);
  });

  test.each<[string, (s: Started) => unknown]>([
    ['a tablet that is locked', (s) => s.inside.controller.setWall({ ...s.app.state.wall, on: true, kiosk: true })],
    ['a device that may only use the dashboard', (s) => { s.app.state = { ...s.app.state, look: { ...s.app.state.look, role: 'use' } }; }],
    ['a page without a hub', (s) => s.inside.controller.disconnect()],
    ['a page that went and came back', async (s) => { s.app.remove(); await settle(s.app); document.body.append(s.app); }],
  ])('%s has it no more, and nothing is asked', async (_what, change) => {
    const s = await start();
    await open(s);
    await write(s);
    await change(s);
    await settle(s.app);
    expect(isOpen(s)).toBe(false);
    expect(s.app.templateOpen).toBeNull();
    expect(s.inside.ctx.templates!.preview).toBeUndefined();
  });

  test('does not open where nobody may change a template', async () => {
    const s = await start();
    await s.act(() => s.inside.controller.setWall({ ...s.app.state.wall, on: true, kiosk: true }));
    await s.send(s.app, 'template-edit', { id: A, text: text('Strak') });
    expect(s.app.templateOpen).toBeNull();
  });

  test('a flow that shows another dashboard, and the rest screen, wait for who writes', async () => {
    const s = await start();
    await open(s);
    await write(s);
    const page = s.app as unknown as { wallAction(action: object): boolean; mayRest(): boolean };
    expect(page.mayRest()).toBe(false);
    await s.act(() => expect(page.wallAction({ do: 'show', board: 'd-2' })).toBe(true));
    expect([isOpen(s), asks(s), s.app.state.boardId]).toEqual([true, false, OVERVIEW_ID]);
    await s.send(editor(s), 'close');
    expect(page.mayRest()).toBe(true);
  });

  test('the files open over it, and go with it', async () => {
    const s = await start();
    const window = await open(s);
    const done = vi.fn();
    await s.act(() => window.dispatchEvent(new CustomEvent('pick-file', { detail: { kind: 'picture', done }, bubbles: true, composed: true, cancelable: true })));
    expect([s.app.filesOpen !== null, isOpen(s)]).toEqual([true, true]);
    await s.send(window, 'close');
    expect([s.app.filesOpen, done.mock.calls]).toEqual([null, [[null]]]);
  });

  test('what this device allows the CSS of one it allows a copy that is kept', async () => {
    const s = await start();
    const window = await open(s, { id: NEW, text: text('Kopie', '::part(kop) { color: red }') });
    expect(window.cssAllowed!(NEW, 'x')).toBe(false);
    await s.send(window, 'template-css', { id: NEW, css: 'x', on: true });
    expect(window.cssAllowed!(NEW, 'x')).toBe(true);
  });
});
