// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import { panelSectionId, type SectionLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import { PLAN_LISTS_KEY, type AppEnvironment, type MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import type { Wall } from '../../../src/ui/app/wall';
import type { MhDashboard } from '../../../src/ui/screens/dashboard-screen';
import type { MhPlanSection } from '../../../src/ui/screens/plan-section';
import { defaultWall } from '../../../src/wall/settings';
import { loadApp, windowsSeen } from '../../helpers/app';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, tileLayout } from '../../helpers/layout';
import { planRoom } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';
import { noteTile } from '../../helpers/value-text';
import '../../helpers/quick-style';
import '../../helpers/shadow-focus';

// A floor plan in the whole app.

const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

beforeAll(loadApp, 60_000);
beforeEach(() => { vi.stubGlobal('matchMedia', () => media); window.localStorage.clear(); });
afterEach(() => { document.body.replaceChildren(); window.location.hash = ''; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const lamp = (id: string, deviceId: string) => tileLayout({ kind: 'light', id, deviceId, size: 'single', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' });
/** What stands under the title of these settings: what the tile is in. */
const under = (settings: HTMLElement): string => (deep(settings, 'mh-sheet') as HTMLElement & { subheading: string }).subheading;

/** The app with a dashboard that is a panel with this section, while that is arranged. */
async function arranging(section: Partial<SectionLayout>) {
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: hubLayout([overview(null), board('d-1', [ownSection(panelSectionId('d-1'), [], section)], { arrangement: { kind: 'panel' } })]) };
  const app = document.createElement('mh-app') as MhApp;
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  app.environment = environment;
  document.body.append(app);
  windowsSeen(app, 'mh-tile-panel', 'mh-widget-panel', 'mh-add-panel');
  await settle(app);
  const dashboard = deep(app, 'mh-dashboard') as MhDashboard;
  dashboard.dispatchEvent(new CustomEvent('navigate', { detail: { to: 'board:d-1' } }));
  await settle(app);
  deep(app, 'mh-rail').dispatchEvent(new CustomEvent('toggle-edit', { bubbles: true, composed: true }));
  await settle(app);
  const press = async (root: ParentNode, selector: string, text: string): Promise<void> => {
    deepAll(root, selector).find((one) => one.textContent!.trim() === text)!.click();
    await settle(app);
  };
  return {
    app, press, panel: () => dashboard.board!.panel!,
    /** The settings of a tile, as its menu opens them. */
    settingsOf: async (id: string, name: string): Promise<HTMLElement> => {
      // the whole face of a tile opens its menu while the dashboard is arranged
      deepAll(app, '[data-tile-id]').find((one) => one.dataset['tileId'] === id)!.shadowRoot!.querySelector<HTMLElement>('.face, [tabindex="0"], button')!.click();
      await settle(app);
      await press(deep(app, 'mh-menu.tile-menu'), '[role="menuitem"]', 'Tegel instellen…');
      return deep(app, name);
    },
    said: () => deep(app, 'mh-snackbar').shadowRoot!.textContent!.replace(/\s+/g, ' ').trim(),
  };
}

test.each([
  ['a device', 't-2', 'mh-tile-panel', 'Tegel in Huis', 'Tegel weghalen'],
  ['a widget', 't-note', 'mh-widget-panel', 'Widget in Huis', 'Widget weghalen'],
])('taking away the tile of %s in its settings leaves the floor plan in a panel, and the other tiles', async (_what, id, name, where, remove) => {
  const a = await arranging({
    name: 'Huis', plan: { floors: [aFloor()] },
    tiles: [{ ...lamp('t-1', 'living-ceiling'), at: [aSpot()] }, lamp('t-2', 'kitchen-ceiling'), noteTile('t-note', 'Vuilnis buiten')],
  });
  const shown = () => a.panel().plan?.tiles.map((tile) => tile.id);
  expect(shown()).toEqual(['t-1', 't-2', 't-note']);
  const settings = await a.settingsOf(id, name);
  // it is a tile in a section like any other, so it has a size too
  expect([under(settings), deepAll(settings, 'h3').some((title) => title.textContent!.trim() === 'Breedte')]).toEqual([where, true]);
  await a.press(settings, 'mh-button', remove);
  expect(shown()).toEqual(['t-1', 't-2', 't-note'].filter((one) => one !== id));
  expect(a.said()).toContain('is van dit dashboard gehaald.');
  await a.press(deep(a.app, 'mh-snackbar'), 'mh-button', 'Ongedaan maken');
  expect(shown()).toEqual(['t-1', 't-2', 't-note']);
});

test('the one tile of a panel is all there is: its settings say so, and without it the panel is empty', async () => {
  const a = await arranging({ tiles: [lamp('t-1', 'living-ceiling')] });
  await a.press(a.app, '.panel-bar mh-button', 'Instellen');
  const settings = deep(a.app, 'mh-tile-panel');
  expect(under(settings)).toBe('Paneel');
  await a.press(settings, 'mh-button', 'Tegel weghalen');
  expect([a.panel().tile, a.panel().missing]).toEqual([null, false]);
});

test('another tile can be chosen for the panel of a floor plan', async () => {
  const a = await arranging({ name: 'Huis', plan: { floors: [aFloor()] }, tiles: [lamp('t-1', 'living-ceiling')] });
  await a.press(a.app, '.panel-bar mh-button', 'Vervangen');
  const add = deep(a.app, 'mh-add-panel') as HTMLElement & { open: boolean; single: boolean; sectionName: string };
  expect([add.open, add.single, add.sectionName]).toEqual([true, true, 'Paneel']);
});

// ----- looking at it -----

interface Look { hash?: string; roomsOpen?: 'popup'; wall?: boolean; twice?: boolean }
const PLAN = 'own:plan';
const NOW = new Date('2026-11-23T12:00:00');

/** The app with a dashboard on which a section has a floor plan: a sensor on it, a room that opens, and a lamp beneath it. */
async function looking({ hash = '', roomsOpen, wall = false, twice = false }: Look = {}) {
  window.location.hash = hash;
  planRoom({ w: 1000, h: 400 });
  const house = toSnapshot(houseRaw('nl'));
  const hub = fakeHub({ ...house, homeyId: HOMEY_ID, scopes: ['homey'] });
  const zone = house.devices['kitchen-ceiling']!.zoneId!;
  const section = (id: string) => ownSection(id, [
    { ...tileLayout({ kind: 'generic', id: `${id}-t-1`, deviceId: 'living-motion', size: 'single', capabilityId: 'alarm_motion' }), at: [aSpot()] }, lamp(`${id}-t-2`, 'kitchen-ceiling'),
  ], { name: 'Huis', plan: { floors: [aFloor('f-in', { rooms: [{ id: 'r-1', name: 'Keuken', zone, shape: { x: 0, y: 0, w: 300, h: 400 }, tap: { do: 'room' } }] })] } });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: { ...hubLayout([overview(null), board('d-1', [section(PLAN), ...(twice ? [section('own:other')] : [])], { name: 'Thuis' })]), ...(roomsOpen ? { roomsOpen } : {}) } };
  config.stored().wall = { ...defaultWall(), on: wall };
  config.stored().startBoard = 'd-1';
  const app = document.createElement('mh-app') as MhApp;
  app.environment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub, browserLanguages: ['nl-NL'],
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  document.body.append(app);
  await settle(app);
  const sections = (root: Element = deep(app, 'mh-dashboard')) => deepAll(root, 'mh-section');
  const plans = (root?: Element) => sections(root).map((one) => one.shadowRoot!.querySelector<MhPlanSection>('mh-plan-section'));
  const inside = app as unknown as { ctx: UiContext; wall: Wall };
  return {
    app, inside, sections, plans, zone, at: () => app.state.boardId,
    popup: () => deep(app, 'mh-popup-screen'),
    /** The button beside the name of a section that shows its plan as a list, or as a plan again. */
    turn: async (at = 0, root?: Element) => { sections(root)[at]!.shadowRoot!.querySelector<HTMLElement>('button.as')!.click(); await settle(app); },
    openRoom: async () => {
      const place = [...plans()[0]!.shadowRoot!.querySelectorAll<HTMLElement>('mh-plan-place')].find(({ dataset }) => dataset['id'] === 'r-1')!;
      place.shadowRoot!.querySelector<HTMLElement>('button')!.click();
      await settle(app);
    },
    /** Whether something on it may move by itself, and whether it let go of what lies under its rooms. */
    moves: (root?: Element) => { const plan = plans(root)[0]!; const drawing = plan.shadowRoot!.querySelector('mh-plan-drawing')!; return [drawing.beats, drawing.away]; },
  };
}

test('a plan shown as a list on this device is a list again after the page was loaded anew, and no other plan is', async () => {
  let s = await looking({ twice: true });
  expect(s.plans().map((plan) => plan !== null)).toEqual([true, true]);
  await s.turn();
  expect([s.plans().map((plan) => plan !== null), window.localStorage.getItem(PLAN_LISTS_KEY)]).toEqual([[false, true], JSON.stringify([PLAN])]);
  document.body.replaceChildren();
  s = await looking({ twice: true });
  expect(s.plans().map((plan) => plan !== null)).toEqual([false, true]);
  await s.turn();
  expect([s.plans().map((plan) => plan !== null), window.localStorage.getItem(PLAN_LISTS_KEY)]).toEqual([[true, true], null]);
});

test.each(['{', '7', '{"own:plan":true}', '[7,null]'])('what is kept of that and cannot be read says nothing: %s', async (kept) => {
  window.localStorage.setItem(PLAN_LISTS_KEY, kept);
  expect((await looking()).plans()[0]).not.toBeNull();
});

test('shown as a list in a window it is a list on the page under it too', async () => {
  const s = await looking();
  s.inside.ctx.popups!.open({ boardId: 'd-1', sectionId: PLAN });
  await settle(s.app);
  expect(s.plans(s.popup())[0]).not.toBeNull();
  await s.turn(0, s.popup());
  expect([s.plans(s.popup()), s.plans()]).toEqual([[null], [null]]);
});

test('the name of a room on it opens the room as the page with the rooms does: as a page, or in a window', async () => {
  let s = await looking();
  await s.openRoom();
  expect([s.at(), s.popup().shadowRoot!.querySelector('mh-popup') !== null && (s.popup() as HTMLElement & { view: unknown }).view]).toEqual([`room:${s.zone}`, null]);
  document.body.replaceChildren();
  s = await looking({ roomsOpen: 'popup' });
  await s.openRoom();
  expect([s.at(), (s.popup() as HTMLElement & { view: { name: string } | null }).view?.name]).toEqual(['d-1', 'Keuken']);
});

test('in the safe look its tiles are ordinary ones, all of them', async () => {
  const s = await looking({ hash: '#veilig' });
  expect([s.plans(), deepAll(s.sections()[0]!, '.tiles > [data-tile-id]').map(({ dataset }) => dataset['tileId'])]).toEqual([[null], [`${PLAN}-t-1`, `${PLAN}-t-2`]]);
});

test('under the rest screen it stands still, on the page and in a window over it', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  const s = await looking({ wall: true });
  expect(s.moves()).toEqual([true, false]);
  s.inside.wall.restNow();
  await vi.waitFor(() => { expect(s.inside.wall.covered).toBe(true); }, 4_000);
  await settle(s.app);
  expect([s.moves(), (s.popup() as HTMLElement & { resting: boolean }).resting]).toEqual([[false, true], true]);
  s.inside.wall.wake();
  await vi.waitFor(() => { expect(s.inside.wall.shown).toBe('none'); }, 4_000);
  await settle(s.app);
  expect([s.moves(), (s.popup() as HTMLElement & { resting: boolean }).resting]).toEqual([[true, false], false]);
});

test('at night nothing on it moves by itself, while everything on it is still to be seen', async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  const s = await looking({ wall: true });
  const quiet = () => [...s.plans()[0]!.shadowRoot!.querySelectorAll('mh-plan-point')].map((point) => point.quiet);
  expect([s.moves(), quiet()]).toEqual([[true, false], [false]]);
  const says = async (night: boolean) => { s.inside.wall.setFlow({ night, at: Date.now() } as never); await settle(s.app); s.inside.wall.wake(); await settle(s.app); };
  await says(true);
  expect([s.inside.wall.night, s.moves(), quiet()]).toEqual([true, [false, false], [true]]);
  await says(false);
  expect([s.moves(), quiet()]).toEqual([[true, false], [false]]);
});
