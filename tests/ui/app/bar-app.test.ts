// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { toSnapshot } from '../../../src/homey/map';
import type { HubLayout } from '../../../src/layout/types';
import { houseRaw } from '../../../src/mock/house';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import type { MhTilePanel } from '../../../src/ui/panels/tile-panel';
import { REBUILD_QUIET_MS } from '../../../src/ui/app/controller';
import type { MenuGroup } from '../../../src/ui/parts/menu';
import type { RailBoard } from '../../../src/ui/screens/rail';
import type { WallAction } from '../../../src/wall/message';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { deep, deepAll } from '../../helpers/deep';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { board, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import '../../helpers/quick-style';

// A dashboard outside the bar, in the whole app: where it stands, and how it is still found.

const phoneListeners = new Set<() => void>();
const phoneMedia = {
  matches: false,
  addEventListener: (_type: string, listener: () => void) => { phoneListeners.add(listener); },
  removeEventListener: (_type: string, listener: () => void) => { phoneListeners.delete(listener); },
};
const media = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-settings-panel', 'mh-tile-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  phoneMedia.matches = false;
  phoneListeners.clear();
  vi.stubGlobal('matchMedia', (query: string) => (query === '(width < 600px)' ? phoneMedia : media));
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 8; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };

const lamp = tileLayout({ kind: 'light', id: 't-lamp', deviceId: 'living-ceiling', size: 'wide', dimCapabilityId: 'dim', onoffCapabilityId: 'onoff' });
/** The dashboard for pop-ups stands first of all, and outside the bar. */
const house = (): HubLayout => hubLayout([
  board('d-pop', [ownSection('own:pop', [sensorTile('t-pop', 'garden-outside')], { name: 'Buitenlucht' })], { name: 'Pop-ups', inBar: false }),
  overview([ownSection('own:a', [lamp])]),
  board('d-1', [ownSection('own:b', [])], { name: 'Boven' }),
]);

async function start({ layout = house(), phone = false, startBoard = null }: { layout?: HubLayout; phone?: boolean; startBoard?: string | null } = {}) {
  phoneMedia.matches = phone;
  const hub = fakeHub({ ...toSnapshot(houseRaw('nl')), homeyId: HOMEY_ID, scopes: ['homey'] });
  const config = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  config.stored().layouts = { [HOMEY_ID]: layout };
  config.stored().startBoard = startBoard;
  let act: (action: WallAction) => boolean = () => false;
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  const environment: AppEnvironment = {
    configStore: config, createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms === REBUILD_QUIET_MS ? 0 : ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'],
    served: {
      pair: async () => 'ok' as const, mayArrange: () => true, knownRole: () => 'edit' as const, onConflict: () => {}, onUnsaved: () => {}, onNight: () => {}, onNewBuild: () => {},
      settled: () => true, reload: () => {}, scanned: () => null, onScanned: () => {}, kind: () => 'tablet' as const,
      wall: { set: () => {}, onAction: (listener) => { act = listener; }, tryOff: async () => null, onName: () => {} },
    },
  };
  app.environment = environment;
  document.body.append(app);
  await settle(app);
  const bar = () => deep(app, phone ? 'mh-nav-bar' : 'mh-rail');
  const buttons = () => [...bar().shadowRoot!.querySelectorAll<HTMLElement>('.boards button')];
  const send = async (target: EventTarget, type: string, detail?: unknown) => { target.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true })); await settle(app); };
  const menu = () => deep(app, 'mh-edit-bar').shadowRoot!.querySelector('mh-section-menu') as HTMLElement & { groups: MenuGroup[]; toggle(open: boolean): void };
  return {
    app, config, send,
    /** What stands in the bar, and what of it see-through. */
    bar: () => buttons().map((b) => b.querySelector('.name')!.textContent), faded: () => buttons().filter((b) => b.classList.contains('unlisted')).map((b) => b.getAttribute('aria-label')),
    current: () => bar().shadowRoot!.querySelector('[aria-current="page"] .name')!.textContent,
    go: async (name: string) => { buttons().find((b) => b.querySelector('.name')!.textContent === name)!.click(); await settle(app); },
    edit: () => send(deep(app, 'mh-rail'), 'toggle-edit'), done: () => send(deep(app, 'mh-edit-bar'), 'done'), undo: () => send(deep(app, 'mh-edit-bar'), 'undo'),
    /** The choice in the menu of the dashboard, which opens for it. */
    choice: async () => {
      menu().toggle(true);
      await settle(app);
      return deepAll(menu(), '[role="menuitemcheckbox"]').find((el) => el.textContent!.includes('Niet in de balk'))!;
    },
    stored: () => config.stored().layouts[HOMEY_ID]!.dashboards.map((d) => [d.id, d.inBar]),
    settings: () => deep(app, 'mh-settings-panel') as HTMLElement & { boards: RailBoard[]; startBoard: string | null },
    does: async (action: WallAction) => { const done = act(action); await settle(app); return done; },
  };
}

test('a dashboard outside the bar does not stand there, and this device begins with one that does', async () => {
  const s = await start();
  expect([s.bar(), s.faded(), s.current()]).toEqual([['Overzicht', 'Boven', 'Kamers'], [], 'Overzicht']);
});

test('while editing it is found, see-through; opened, it stays until another dashboard is chosen', async () => {
  const s = await start();
  await s.edit();
  expect([s.bar(), s.faded()]).toEqual([['Pop-ups', 'Overzicht', 'Boven', 'Kamers'], ['Pop-ups, niet in de balk']]);
  await s.go('Pop-ups');
  expect([s.app.state.editing, s.bar(), s.faded(), s.current()]).toEqual([false, ['Pop-ups', 'Overzicht', 'Boven', 'Kamers'], ['Pop-ups, niet in de balk'], 'Pop-ups']);
  await s.go('Boven');
  expect([s.bar(), s.faded(), s.current()]).toEqual([['Overzicht', 'Boven', 'Kamers'], [], 'Boven']);
});

test('the menu of a dashboard takes it out of the bar and puts it back; both can be undone', async () => {
  const s = await start({ layout: hubLayout([overview([ownSection('own:a', [lamp])]), board('d-1', [ownSection('own:b', [])], { name: 'Boven' })]) });
  await s.go('Boven');
  await s.edit();
  expect((await s.choice()).getAttribute('aria-checked')).toBe('false');
  (await s.choice()).click();
  await settle(s.app);
  // the menu stays, so that what was chosen is seen
  expect([(await s.choice()).getAttribute('aria-checked'), s.stored(), s.faded()]).toEqual(['true', [['overview', undefined], ['d-1', false]], ['Boven, niet in de balk']]);
  await s.undo();
  expect([s.stored(), s.faded()]).toEqual([[['overview', undefined], ['d-1', undefined]], []]);
  (await s.choice()).click();
  await settle(s.app);
  // done, it is still the one that is open
  await s.done();
  expect([s.bar(), s.faded(), s.current()]).toEqual([['Overzicht', 'Boven', 'Kamers'], ['Boven, niet in de balk'], 'Boven']);
  await s.edit();
  (await s.choice()).click();
  await settle(s.app);
  expect([s.stored(), s.faded()]).toEqual([[['overview', undefined], ['d-1', undefined]], []]);
});

test('the Overzicht stays in the bar: its choice says why', async () => {
  const s = await start();
  await s.edit();
  const choice = await s.choice();
  expect([choice.getAttribute('aria-disabled'), choice.getAttribute('aria-checked'), choice.textContent]).toEqual(['true', 'false', expect.stringContaining('Het Overzicht staat altijd in de balk.')]);
  choice.click();
  await settle(s.app);
  expect(s.stored()).toEqual([['d-pop', false], ['overview', undefined], ['d-1', undefined]]);
});

test('on a phone too: only the one that is open stands in the bar', async () => {
  const s = await start({ phone: true });
  expect([s.bar(), s.faded()]).toEqual([['Overzicht', 'Boven', 'Kamers'], []]);
  await s.send(deep(s.app, 'mh-dashboard'), 'navigate', { to: 'board:d-pop' });
  expect([s.bar(), s.faded(), s.current()]).toEqual([['Pop-ups', 'Overzicht', 'Boven', 'Kamers'], ['Pop-ups, niet in de balk'], 'Pop-ups']);
  await s.go('Overzicht');
  expect(s.bar()).toEqual(['Overzicht', 'Boven', 'Kamers']);
});

test('it can still be chosen: for a tap, as what this device begins with, and by a flow', async () => {
  const s = await start();
  expect(s.settings().boards.map((b) => b.name)).toEqual(['Pop-ups', 'Overzicht', 'Boven', 'Kamers']);
  await s.edit();
  await s.send(deep(s.app, 'mh-dashboard'), 'open-tile', { tileId: 't-lamp' });
  const panel = deep(s.app, 'mh-tile-panel') as MhTilePanel;
  expect([panel.boards.map((b) => b.name), panel.gestures!.popups('tap')[0]!.name]).toEqual([['Pop-ups', 'Overzicht', 'Boven', 'Kamers'], 'Pop-ups']);
  await s.done();
  expect(await s.does({ do: 'show', board: 'd-pop' })).toBe(true);
  expect([s.current(), s.faded()]).toEqual(['Pop-ups', ['Pop-ups, niet in de balk']]);
});

test('a device that begins with it opens it, and the bar leads back', async () => {
  const s = await start({ startBoard: 'd-pop' });
  expect([s.current(), s.faded()]).toEqual(['Pop-ups', ['Pop-ups, niet in de balk']]);
  await s.go('Overzicht');
  expect([s.current(), s.bar()]).toEqual(['Overzicht', ['Overzicht', 'Boven', 'Kamers']]);
});
