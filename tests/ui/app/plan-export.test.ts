// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { SectionLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { MhApp } from '../../../src/ui/app/app';
import type { MhSettingsPanel } from '../../../src/ui/panels/settings-panel';
import { loadApp } from '../../helpers/app';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { aFloor, aSpot } from '../../helpers/plans';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// The layout as a file, with the floor plans or without them.

beforeAll(loadApp, 60_000);
beforeEach(() => { vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} })); window.localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const planned = (): SectionLayout => ownSection('own:plan', [tileLayout({ kind: 'light', id: 't-1', deviceId: 'living-ceiling', size: 'single', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' }, { at: [aSpot()] })],
  { name: 'Camper', plan: { floors: [aFloor('f-in')] } });

async function settings(sections: SectionLayout[]) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview(null), board('d-1', sections)]) };
  const files: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => { files.push(file as Blob); return 'blob:x'; });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  document.body.append(app);
  await settle(app);
  deep(app, 'mh-dashboard').dispatchEvent(new CustomEvent('navigate', { detail: { to: 'settings' } }));
  await settle(app);
  const panel = deep(app, 'mh-settings-panel') as MhSettingsPanel;
  return {
    toggle: () => deepAll(panel, 'mh-switch').find((one) => one.getAttribute('label') === 'Met plattegronden'),
    settle: () => settle(app),
    /** The section in the file that is made now. */
    save: async (): Promise<SectionLayout> => {
      deepAll(panel, 'mh-button').find((one) => one.textContent!.trim() === 'Bewaren')!.click();
      await settle(app);
      return (JSON.parse(await files.at(-1)!.text()) as { dashboards: { id: string; sections: SectionLayout[] }[] }).dashboards.find(({ id }) => id === 'd-1')!.sections[0]!;
    },
  };
}

test('in a house with a floor plan it goes along, unless somebody says no', async () => {
  const s = await settings([planned()]);
  expect((await s.save()).plan!.floors.length).toBe(1);
  s.toggle()!.dispatchEvent(new CustomEvent('change', { detail: { checked: false }, bubbles: true, composed: true }));
  await s.settle();
  const without = await s.save();
  expect([without.plan, without.tiles.map(({ id, at }) => [id, at])]).toEqual([undefined, [['t-1', undefined]]]);
});

test('without one there is nothing to choose', async () => {
  const s = await settings([ownSection('own:a')]);
  expect(s.toggle()).toBeUndefined();
  expect((await s.save()).id).toBe('own:a');
});
