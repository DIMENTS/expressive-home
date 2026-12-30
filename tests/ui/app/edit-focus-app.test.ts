// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import { houseRaw } from '../../../src/mock/house';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import { deepActiveElement } from '../../../src/ui/parts/focus-trap';
import { loadApp } from '../../helpers/app';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { flowTile, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { noteTile } from '../../helpers/value-text';
import '../../helpers/quick-style';

// While the dashboard is edited a panel opens from the menu of a tile, in the whole app: where the focus is after it.

const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

beforeAll(loadApp, 60_000);
beforeEach(() => { vi.stubGlobal('matchMedia', () => media); window.localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

async function start() {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview([ownSection('own:a', [
    tileLayout({ kind: 'light', id: 't-lamp', deviceId: 'living-ceiling', size: 'single', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }),
    noteTile('t-note', 'Vuilnis buiten'), flowTile('t-flow', 'flow-1'),
  ])])]) };
  const app = document.createElement('mh-app') as MhApp;
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  deep(app, 'mh-rail').dispatchEvent(new CustomEvent('toggle-edit', { bubbles: true, composed: true }));
  await settle(app);
  return app;
}

test.each([
  ['the settings of a device', 't-lamp', 'Tegel instellen…', 'mh-tile-panel'],
  ['the settings of a widget', 't-note', 'Tegel instellen…', 'mh-widget-panel'],
  ['when a tile is shown', 't-flow', 'Tonen als…', 'mh-show-panel'],
])('%s: closed, the focus is on the tile it was about', async (_what, id, choice, name) => {
  const app = await start();
  const tile = () => deepAll(app, '[data-tile-id]').find((one) => one.dataset['tileId'] === id)!;
  tile().focus();
  const had = deepActiveElement()!;
  expect(had.getRootNode()).toBe(tile().shadowRoot);
  had.click();
  await settle(app);
  const item = deepAll(deep(app, 'mh-menu.tile-menu'), '[role="menuitem"]').find((one) => one.textContent!.trim() === choice)!;
  item.focus();
  item.click();
  await settle(app);
  const sheet = deep(deep(app, name), 'mh-sheet') as HTMLElement & { open: boolean };
  expect([sheet.open, deepActiveElement()!.getRootNode() === sheet.shadowRoot]).toEqual([true, true]);
  deepActiveElement()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true, cancelable: true }));
  await settle(app);
  expect(sheet.open).toBe(false);
  // the elements themselves would make a very long message
  expect([deepActiveElement()!.localName, deepActiveElement() === had]).toEqual([had.localName, true]);
});
