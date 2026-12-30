// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { OVERVIEW_ID, panelSectionId, type HubLayout, type SectionLayout, type TileLayout } from '../../../src/layout/types';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { WIDGETS_KEY } from '../../../src/widgets/library-source';
import { loadApp } from '../../helpers/app';
import { camperSnapshot } from '../../helpers/fake-hub';
import { deep, deepAll, deepText } from '../../helpers/deep';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';

// Integration tests for flexible grids, panel confirmation, single-mode add panel, and panel removal in mh-app.

const phoneListeners = new Set<() => void>();
const phoneMedia = {
  matches: false,
  media: '(width < 600px)',
  addEventListener: (_type: string, listener: () => void) => { phoneListeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { phoneListeners.delete(listener); },
};
const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

beforeAll(loadApp, 60_000);

beforeEach(() => {
  phoneMedia.matches = false;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phoneMedia : media));
  window.localStorage.clear();
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const settle = async (app: MhApp) => {
  for (let i = 0; i < 6; i += 1) {
    await new Promise((r) => setTimeout(r, 0));
    await app.updateComplete;
  }
};

const setPhone = async (app: MhApp, phone: boolean) => {
  phoneMedia.matches = phone;
  for (const listener of [...phoneListeners]) listener();
  await settle(app);
};

async function start(layout?: HubLayout) {
  const { fakeHub, memoryConfig, HOMEY_ID } = await import('../../helpers/fake-hub');
  const snapshot = camperSnapshot();
  const hub = fakeHub(snapshot);
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'paired' });
  if (layout) configStore.stored().layouts = { [HOMEY_ID]: layout };
  const app = document.createElement('mh-app') as MhApp;
  const served: NonNullable<AppEnvironment['served']> = {
    pair: async () => 'ok',
    mayArrange: () => true,
    knownRole: () => 'edit',
    onConflict: () => {},
    onUnsaved: () => {},
    onNight: () => {},
    onNewBuild: () => {},
    settled: () => true,
    reload: () => {},
    scanned: () => null,
    onScanned: () => {},
    kind: () => 'tablet',
  };
  app.environment = {
    configStore,
    createRealClient: () => hub,
    createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); },
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    served,
  };
  document.body.append(app);
  await settle(app);
  const storedLayout = () => configStore.stored().layouts?.[HOMEY_ID];
  return { app, hub, snapshot, storedLayout };
}

const dash = (app: MhApp) => deep(app, 'mh-dashboard');

function railButton(app: MhApp, label: string): HTMLButtonElement {
  return [...deep(app, 'mh-rail').shadowRoot!.querySelectorAll('button')].find((b) => b.textContent!.includes(label))!;
}

async function enterEditAndOpenLayout(app: MhApp) {
  railButton(app, 'Bewerken').click();
  await settle(app);
  const menuHost = deep(deep(app, 'mh-edit-bar'), 'mh-section-menu');
  menuHost.shadowRoot!.querySelector<HTMLButtonElement>('.trigger')!.click();
  await settle(app);
  const layoutItem = deepAll(menuHost, '[role="menuitem"]').find((item) => item.textContent!.includes('Indeling…')) as HTMLElement;
  layoutItem.click();
  await settle(app);
  return deep(app, 'mh-board-layout-panel') as HTMLElement & { open: boolean; automatic: boolean; arrangement: unknown };
}

test('board menu Layout opens mh-board-layout-panel and switching automatic Overzicht to 3-column grid freezes it', async () => {
  const { app, storedLayout } = await start();
  const layoutPanel = await enterEditAndOpenLayout(app);
  expect(layoutPanel.open).toBe(true);
  expect(layoutPanel.automatic).toBe(true);

  const gridOption = deepAll(layoutPanel, '[data-id="grid"]')[0] as HTMLElement;
  gridOption.click();
  await settle(app);

  const overview = storedLayout()!.dashboards.find((d) => d.id === OVERVIEW_ID)!;
  expect(overview.sections).not.toBeNull();
  expect(overview.arrangement).toEqual({ kind: 'grid', columns: 3 });
  const flowGrid = dash(app).shadowRoot!.querySelector<HTMLElement>('.flow-grid');
  expect(flowGrid?.dataset['columns']).toBe('3');
});

test('switching populated dashboard to panel confirms, preserves chosen keepTileId, cancels cleanly, and supports undo', async () => {
  const { app, storedLayout } = await start();
  const layoutPanel = await enterEditAndOpenLayout(app);

  const panelOption = () => deepAll(layoutPanel, '[data-id="panel"]')[0] as HTMLElement;
  panelOption().click();
  await settle(app);

  const confirmDialog = () => deep(app, 'mh-dialog.panel-confirm-dialog') as HTMLElement & { open: boolean };
  expect(confirmDialog().open).toBe(true);
  const radioList = deep(confirmDialog(), 'mh-radio-list') as HTMLElement & { options: { id: string; label: string }[]; value: string };
  expect(radioList.options.length).toBeGreaterThan(1);

  // Cancel keeps original dashboard untouched and resets the choice button
  const cancelBtn = [...confirmDialog().querySelectorAll('mh-button')].find((b) => b.textContent!.includes('Annuleren'))!;
  cancelBtn.click();
  await settle(app);
  expect(confirmDialog().open).toBe(false);
  expect(storedLayout()?.dashboards.find((d) => d.id === OVERVIEW_ID)?.arrangement).toBeUndefined();
  const kindGroup = deepAll(layoutPanel, 'mh-choice-group')[0] as HTMLElement & { value: string };
  expect(kindGroup.value).toBe('standard');

  // Opening panel choice again works and confirms with the second tile chosen
  panelOption().click();
  await settle(app);
  expect(confirmDialog().open).toBe(true);
  const secondTile = radioList.options[1]!;
  radioList.shadowRoot!.querySelectorAll<HTMLElement>('[role="radio"]')[1]!.click();
  await settle(app);
  expect(radioList.value).toBe(secondTile.id);

  const goBtn = [...confirmDialog().querySelectorAll('mh-button')].find((b) => b.textContent!.includes('Paneel maken'))!;
  goBtn.click();
  await settle(app);

  expect(confirmDialog().open).toBe(false);
  const panelBoard = storedLayout()!.dashboards.find((d) => d.id === OVERVIEW_ID)!;
  expect(panelBoard.arrangement).toEqual({ kind: 'panel' });
  expect(panelBoard.sections).toHaveLength(1);
  expect(panelBoard.sections![0]!.id).toBe(panelSectionId(OVERVIEW_ID));
  expect(panelBoard.sections![0]!.tiles.map((t) => t.id)).toEqual([secondTile.id]);

  // Undo from the edit bar restores the prior standard overview
  const undoBtn = [...deep(app, 'mh-edit-bar').shadowRoot!.querySelectorAll('mh-button')].find((b) => b.textContent!.includes('Ongedaan maken'))!;
  undoBtn.click();
  await settle(app);
  const restored = storedLayout()!.dashboards.find((d) => d.id === OVERVIEW_ID)!;
  expect(restored.arrangement).toBeUndefined();
  expect(restored.sections).toBeNull();
});

test('creating a panel dashboard uses empty panel -> single add panel -> sets device tile and keeps widget-panel open for settable widgets', async () => {
  const { app, storedLayout } = await start();
  railButton(app, 'Bewerken').click();
  await settle(app);
  railButton(app, 'Nieuw').click();
  await settle(app);

  const dialog = deep(app, 'mh-name-icon-dialog.board') as HTMLElement & { open: boolean; chooseArrangement: boolean };
  expect(dialog.open).toBe(true);
  expect(dialog.chooseArrangement).toBe(true);

  deepAll(dialog, '[data-id="panel"]')[0]!.click();
  await settle(app);
  deepAll(dialog, 'mh-button').find((b) => b.textContent!.trim() === 'Maken')!.click();
  await settle(app);

  const boards = storedLayout()!.dashboards;
  expect(boards).toHaveLength(2);
  const created = boards[1]!;
  expect(created.arrangement).toEqual({ kind: 'panel' });
  expect(deepText(dash(app))).toContain('Kies een tegel of widget');

  // Empty panel CTA opens add-panel in single mode
  const pickBtn = [...dash(app).shadowRoot!.querySelectorAll('mh-button')].find((b) => b.textContent!.includes('Tegel of widget kiezen'))!;
  pickBtn.click();
  await settle(app);

  const addPanel = deep(app, 'mh-add-panel') as HTMLElement & { open: boolean; single: boolean; sectionName: string };
  expect(addPanel.open).toBe(true);
  expect(addPanel.single).toBe(true);
  expect(addPanel.sectionName).toBe('Paneel');

  // Multi-tile device picks only its primary tile and closes add-panel
  const devList = deep(addPanel, 'mh-device-list');
  devList.shadowRoot!.querySelector<HTMLElement>('[data-device="device-13"] mh-button')!.click();
  await settle(app);
  expect(addPanel.open).toBe(false);
  expect(storedLayout()!.dashboards[1]!.sections![0]!.tiles).toHaveLength(1);
  expect(dash(app).shadowRoot!.querySelector('.panel-stage')).not.toBeNull();

  // Replace with a settable built-in widget (note): add-panel close must NOT clobber widget-panel
  const replaceBtn = [...dash(app).shadowRoot!.querySelectorAll<HTMLElement>('.panel-bar mh-button')].find((b) => b.textContent!.includes('Vervangen'))!;
  replaceBtn.click();
  await settle(app);
  expect(addPanel.open).toBe(true);

  deepAll(addPanel, '[data-id="widgets"]')[0]!.click();
  await settle(app);
  const noteBtn = addPanel.shadowRoot!.querySelector<HTMLElement>('[data-widget="note"] mh-button')!;
  noteBtn.click();
  await settle(app);

  const widgetPanel = deep(app, 'mh-widget-panel') as HTMLElement & { open: boolean; inPanel: boolean; sectionName: string };
  expect(addPanel.open).toBe(false);
  expect(widgetPanel.open).toBe(true);
  expect(widgetPanel.inPanel).toBe(true);
  expect(widgetPanel.sectionName).toBe('Paneel');
});

test('removing panel tile from tile-panel clears the panel with undo notice, and canSize is false on phone', async () => {
  const layout: HubLayout = {
    dashboards: [
      { id: OVERVIEW_ID, name: null, icon: null, sections: null },
      {
        id: 'd-panel',
        name: 'Paneel',
        icon: 'fit_width',
        arrangement: { kind: 'panel' },
        sections: [{
          id: panelSectionId('d-panel'),
          kind: 'own',
          column: 'left',
          name: null,
          icon: null,
          hero: null,
          tiles: [{
            id: 't-panel',
            spec: { kind: 'sensor', id: 't-panel', deviceId: 'device-13', capabilityId: 'measure_temperature', size: 'single', showCapabilityTitle: true },
            size: 'single',
            label: null,
            icon: null,
            source: 'device',
          }],
        }],
      },
    ],
    known: [],
    names: {},
  };
  const { app, storedLayout } = await start(layout);

  // Switch to the panel board via rail
  railButton(app, 'Paneel').click();
  await settle(app);

  // On phone, panel board disables tile resizing (canSize false) while overview enables it
  await setPhone(app, true);
  const navBar = () => deep(app, 'mh-nav-bar') as HTMLElement & { canSize: boolean };
  expect(navBar().canSize).toBe(false);

  dash(app).dispatchEvent(new CustomEvent('navigate', { detail: { to: `board:${OVERVIEW_ID}` }, bubbles: true, composed: true }));
  await settle(app);
  expect(navBar().canSize).toBe(true);

  dash(app).dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:d-panel' }, bubbles: true, composed: true }));
  await settle(app);
  await setPhone(app, false);

  // Edit panel -> Instellen -> mh-tile-panel (with inPanel = true) -> remove clears panel via set-panel-tile
  railButton(app, 'Bewerken').click();
  await settle(app);
  const settingsBtn = [...dash(app).shadowRoot!.querySelectorAll<HTMLElement>('.panel-bar mh-button')].find((b) => b.textContent!.includes('Instellen'))!;
  settingsBtn.click();
  await settle(app);

  const tilePanel = deep(app, 'mh-tile-panel') as HTMLElement & { open: boolean; inPanel: boolean };
  expect(tilePanel.open).toBe(true);
  expect(tilePanel.inPanel).toBe(true);

  const removeBtn = [...tilePanel.shadowRoot!.querySelectorAll('mh-button')].find((b) => b.textContent!.includes('Tegel weghalen'))!;
  removeBtn.click();
  await settle(app);

  expect(tilePanel.open).toBe(false);
  expect(storedLayout()!.dashboards.find((d) => d.id === 'd-panel')!.sections).toEqual([]);
  expect(deepText(dash(app))).toContain('Kies een tegel of widget');
  expect(deepText(deep(app, 'mh-snackbar'))).toContain('van dit dashboard gehaald');
});

describe('a widget that says that it is not for a panel', () => {
  const card = (id: string): TileLayout => tileLayout({ kind: 'widget', id, size: 'single', widget: 'own:card', settings: {} });
  const filling = (id: string): TileLayout => tileLayout({ kind: 'widget', id, size: 'single', widget: 'own:room', settings: {} });
  const sensor = (id: string): TileLayout => sensorTile(id, 'device-13');

  /** The house has two own widgets, and only one of them can fill a panel. */
  async function choosePanel(sections: SectionLayout[]) {
    const { HOMEY_ID } = await import('../../helpers/fake-hub');
    const widget = (id: string, name: string, panel: boolean) => ({
      format: 'expressive-home-widget', version: 2, id, name, html: '<p>Hi</p>', css: '', js: '', permissions: [], sizes: { cols: [1, 2], panel },
    });
    window.localStorage.setItem(WIDGETS_KEY, JSON.stringify({ [HOMEY_ID]: { revision: 1, widgets: [widget('card', 'Kaartje', false), widget('room', 'Kamerkaart', true)] } }));
    const { app, storedLayout } = await start(hubLayout([overview(sections)]));
    const layoutPanel = await enterEditAndOpenLayout(app);
    const choose = async () => {
      deepAll(layoutPanel, '[data-id="panel"]')[0]!.click();
      await settle(app);
    };
    await choose();
    const dialog = deep(app, 'mh-dialog.panel-confirm-dialog') as HTMLElement & { open: boolean };
    return {
      app, dialog, choose,
      board: () => storedLayout()!.dashboards.find((d) => d.id === OVERVIEW_ID)!,
      kept: () => storedLayout()!.dashboards.find((d) => d.id === OVERVIEW_ID)!.sections!.flatMap((s) => s.tiles).map((t) => t.id),
      choices: () => deepAll(dialog, '[role="radio"]').map((r) => [r.textContent!.trim(), r.getAttribute('aria-disabled') === 'true', r.getAttribute('aria-checked') === 'true']),
      press: async (label: string) => {
        [...dialog.querySelectorAll('mh-button')].find((b) => b.textContent!.includes(label))!.click();
        await settle(app);
      },
    };
  }

  test('stands in the question which tile stays, off and with the reason, and the first that can fill one is chosen', async () => {
    const s = await choosePanel([ownSection('own:s-1', [card('t-1'), filling('t-2'), sensor('t-3')])]);
    expect(s.dialog.open).toBe(true);
    expect(s.choices()).toEqual([['Kaartje · Niet als paneel', true, false], ['Kamerkaart', false, true], [expect.any(String), false, false]]);
    // a click does not choose it, and the arrow keys pass it by
    deepAll(s.dialog, '[role="radio"]')[0]!.click();
    await settle(s.app);
    expect(s.choices().map(([, , chosen]) => chosen)).toEqual([false, true, false]);
    deepAll(s.dialog, '[role="radio"]')[1]!.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, composed: true, cancelable: true }));
    await settle(s.app);
    expect(s.choices().map(([, , chosen]) => chosen)).toEqual([false, false, true]);
    await s.press('Paneel maken');
    expect(s.board().arrangement).toEqual({ kind: 'panel' });
    expect(s.kept()).toEqual(['t-3']);
  });

  test('does not stay when it is the only tile: the app says so first, and the panel is empty', async () => {
    for (const sections of [[ownSection('own:s-1', [card('t-1')])], [heroSection(), ownSection('own:s-1', [card('t-1'), card('t-2')])]]) {
      const s = await choosePanel(sections);
      expect(s.dialog.open).toBe(true);
      expect(s.board().arrangement).toBeUndefined();
      // there is nothing to choose, only something to know
      expect(s.choices()).toEqual([]);
      expect(deepText(s.dialog)).toContain('kan geen paneel vullen');

      await s.press('Annuleren');
      expect(s.dialog.open).toBe(false);
      expect(s.board().arrangement).toBeUndefined();
      expect(s.kept()).toContain('t-1');

      await s.choose();
      await s.press('Paneel maken');
      expect(s.board()).toMatchObject({ arrangement: { kind: 'panel' }, sections: [] });
      expect(deepText(dash(s.app))).toContain('Kies een tegel of widget');
      document.body.replaceChildren();
    }
  });

  test('stays where it is on a panel already, and one that can fill a panel goes there without a question', async () => {
    const alone = await choosePanel([ownSection('own:s-1', [filling('t-2')])]);
    expect(alone.dialog.open).toBe(false);
    expect(alone.kept()).toEqual(['t-2']);
    document.body.replaceChildren();

    // the same house, with a panel from before the widget said so
    const { app, storedLayout } = await start(hubLayout([board(OVERVIEW_ID, [ownSection(panelSectionId(OVERVIEW_ID), [card('t-1')])], { arrangement: { kind: 'panel' } })]));
    const layoutPanel = await enterEditAndOpenLayout(app);
    deep(layoutPanel, '[role="switch"]').click();
    await settle(app);
    const [panel] = storedLayout()!.dashboards;
    expect(panel).toMatchObject({ arrangement: { kind: 'panel', hideHeader: true } });
    expect(panel!.sections!.flatMap((section) => section.tiles).map((tile) => tile.id)).toEqual(['t-1']);
  });
});
