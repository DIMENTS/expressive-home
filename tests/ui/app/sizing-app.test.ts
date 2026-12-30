// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { HubLayout } from '../../../src/layout/types';
import { toSnapshot } from '../../../src/homey/map';
import { houseRaw } from '../../../src/mock/house';
import { loadApp } from '../../helpers/app';
import { deep, deepAll, deepText } from '../../helpers/deep';
import '../../helpers/quick-style';

// "Tegels breder of smaller" on a phone.

const phoneListeners = new Set<() => void>();
const phoneMedia = {
  matches: false, media: '(width < 600px)',
  addEventListener: (_type: string, listener: () => void) => { phoneListeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { phoneListeners.delete(listener); },
};
const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

beforeAll(loadApp, 60_000);
beforeEach(() => {
  phoneMedia.matches = true;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phoneMedia : media));
  window.localStorage.clear();
});
afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const setPhone = async (app: MhApp, phone: boolean) => {
  phoneMedia.matches = phone;
  for (const listener of [...phoneListeners]) listener();
  await settle(app);
};

async function start(role: 'use' | 'edit', layout?: HubLayout) {
  const { fakeHub, memoryConfig, HOMEY_ID } = await import('../../helpers/fake-hub');
  // the example house: it has rooms
  const hub = fakeHub(toSnapshot(houseRaw('nl')));
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'paired' });
  if (layout) configStore.stored().layouts = { [HOMEY_ID]: layout };
  const app = document.createElement('mh-app') as MhApp;
  const served: NonNullable<AppEnvironment['served']> = {
    pair: async () => 'ok', mayArrange: () => role !== 'use', knownRole: () => role, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
    settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'phone',
  };
  app.environment = {
    configStore, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'], served,
  };
  document.body.append(app);
  await settle(app);
  const overview = () => configStore.stored().layouts?.[HOMEY_ID]?.dashboards.find((d) => d.id === 'overview');
  return { app, hub, overview };
}

type Tile = HTMLElement & { spec: { id: string; kind: string }; wide: boolean; sizing: boolean; editing: boolean };
const tile = (app: MhApp, id: string) => deepAll(app, '[data-tile-id]').find((el) => el.dataset['tileId'] === id) as Tile;
const nav = (app: MhApp) => deep(app, 'mh-nav-bar') as HTMLElement & { canSize: boolean };
const bars = (app: MhApp) => deepAll(app, 'mh-sizing-bar');
async function startSizing(app: MhApp): Promise<void> {
  nav(app).dispatchEvent(new CustomEvent('start-sizing', { bubbles: true, composed: true }));
  await settle(app);
}
const tap = async (app: MhApp, id: string) => {
  tile(app, id).shadowRoot!.querySelector<HTMLElement>('.tile, button')!.click();
  await settle(app);
};
const heard = (app: MhApp) => deep(app, 'mh-dashboard').shadowRoot!.querySelector('.unseen')!.textContent;

test('a tap makes a tile wider or narrower on a phone and does nothing else; the Overzicht stays automatic', async () => {
  const { app, hub, overview } = await start('edit');
  expect(nav(app).canSize).toBe(true);
  await startSizing(app);
  expect(bars(app)).toHaveLength(1);
  const plug = tile(app, 'garden-lights:switch');
  expect([plug.sizing, plug.editing, plug.wide]).toEqual([true, true, false]);
  await tap(app, 'garden-lights:switch');
  expect(overview()).toMatchObject({ sections: null, phoneSizes: { 'garden-lights:switch': 'wide' } });
  expect(tile(app, 'garden-lights:switch').wide).toBe(true);
  expect(heard(app)).toMatch(/ is nu breed$/);
  await tap(app, 'garden-lights:switch');
  expect(overview()!.phoneSizes).toEqual({ 'garden-lights:switch': 'single' });
  expect(heard(app)).toMatch(/ is nu enkel$/);
  expect(hub.setCapability).not.toHaveBeenCalled();
});

test('what cannot change changes nothing and says why', async () => {
  const { app, overview } = await start('edit');
  await startSizing(app);
  const multi = deepAll(app, '[data-tile-id]').find((el) => (el as Tile).spec?.kind === 'multi') as Tile;
  await tap(app, multi.spec.id);
  expect(overview()?.phoneSizes).toBeUndefined();
  expect(deepText(deep(app, 'mh-snackbar'))).toContain('Altijd breed: drie waarden passen niet in een smalle tegel.');
});

test('Klaar, Escape, another screen and a wider window end it', async () => {
  const { app } = await start('edit');
  await startSizing(app);
  deepAll(deep(app, 'mh-sizing-bar'), 'mh-button').find((b) => b.textContent!.includes('Klaar'))!.click();
  await settle(app);
  expect([bars(app).length, tile(app, 'garden-lights:switch').sizing]).toEqual([0, false]);
  await startSizing(app);
  tile(app, 'garden-lights:switch').shadowRoot!.querySelector('.face')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, composed: true }));
  await settle(app);
  expect(bars(app)).toHaveLength(0);
  await startSizing(app);
  await setPhone(app, false);
  await setPhone(app, true);
  expect(bars(app)).toHaveLength(0);
  await startSizing(app);
  nav(app).dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:view:rooms' }, bubbles: true, composed: true }));
  await settle(app);
  // nothing in the rooms is arranged
  expect([bars(app).length, nav(app).canSize]).toEqual([0, false]);
  nav(app).dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:room:living' }, bubbles: true, composed: true }));
  await settle(app);
  expect([deep(app, 'mh-dashboard').shadowRoot!.querySelector('mh-room-head') !== null, nav(app).canSize]).toEqual([true, false]);
});

test('where it cannot be shown it ends, and does not come back by itself', async () => {
  const { app } = await start('edit');
  await startSizing(app);
  const controller = (app as unknown as { controller: { openBoard(id: string): void } }).controller;
  // not through the bar below: as the back button of the browser does
  controller.openBoard('view:rooms');
  await settle(app);
  expect(bars(app)).toHaveLength(0);
  controller.openBoard('overview');
  await settle(app);
  expect([bars(app).length, tile(app, 'garden-lights:switch').sizing]).toEqual([0, false]);
});

test('only a phone that may arrange gets it', async () => {
  const { app } = await start('use');
  expect(nav(app).canSize).toBe(false);
  await startSizing(app);
  expect(bars(app)).toHaveLength(0);
});

test('the page keeps room for the bar, so what has the focus is never under it', async () => {
  const { app } = await start('edit');
  const room = () => document.documentElement.style.getPropertyValue('scroll-padding-top');
  expect(room()).toBe('');
  await startSizing(app);
  expect(room()).toMatch(/px$/);
  deepAll(deep(app, 'mh-sizing-bar'), 'mh-button').find((b) => b.textContent!.includes('Klaar'))!.click();
  await settle(app);
  expect(room()).toBe('');
});
