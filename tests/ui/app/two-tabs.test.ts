import { expect, test } from 'vitest';
import type { HomeySnapshot } from '../../../src/homey/types';
import { createSwitchableTranslate } from '../../../src/i18n';
import { createStore } from '../../../src/state/store';
import type { LayoutEdit, TilePatch } from '../../../src/layout/edit';
import type { HubLayout } from '../../../src/layout/types';
import { createLocalConfigStore, STORAGE_KEY } from '../../../src/storage/local-store';
import { createController } from '../../../src/ui/app/controller';
import { camperSnapshot, fakeHub, HOMEY_ID } from '../../helpers/fake-hub';
import { board, heroSection, ownSection, sensorTile } from '../../helpers/layout';
import { listTile } from '../../helpers/lists';
import { asOlderPage } from '../../helpers/older-page';
import { album, backdrop, roomPhoto } from '../../helpers/photos';

// Two tabs of one browser over one storage: what one saves, the other takes over.

const settle = async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); };

/** A storage with storage events to the other tabs, only when the value really changes, as in a browser. */
function browser(connection: { homeyId: string | null; localAddress: string | null; apiKey: string | null } = { homeyId: HOMEY_ID, localAddress: null, apiKey: 'test-key' }) {
  const items = new Map<string, string>([[STORAGE_KEY, JSON.stringify({ version: 3, connection, theme: {}, sectionSeeds: {}, language: null, layouts: {} })]]);
  const changed = new Map<number, () => void>();
  const queue: (() => void)[] = [];
  let tabs = 0;
  const counts = { writes: 0 };
  /** Writes one key; the app only listens to the one with the settings. */
  function write(key: string, next: string, by: number): void {
    if (next === items.get(key)) return;
    items.set(key, next);
    if (key !== STORAGE_KEY) return;
    counts.writes += 1;
    for (const [other, on] of changed) if (other !== by) queue.push(on);
  }
  async function openTab(snapshot: HomeySnapshot) {
    const id = (tabs += 1);
    const hub = fakeHub(snapshot);
    const storage = {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, next: string) => { write(key, next, id); },
      removeItem: (key: string) => { items.delete(key); },
    };
    const controller = createController({
      configStore: createLocalConfigStore(storage), store: createStore((flush) => flush()), createRealClient: () => hub, createDemoClient: () => hub, notify: () => {},
      setTimeout: () => 0, clearTimeout: () => {}, t: createSwitchableTranslate('nl'), browserLanguages: ['nl'],
    });
    changed.set(id, () => { void controller.reloadStored(); });
    await controller.start();
    await settle();
    return { controller, hub };
  }
  /** Hands out the storage events until none are left; the number of them. */
  async function rest(limit = 50): Promise<number> {
    let rounds = 0;
    while (queue.length > 0 && rounds < limit) {
      queue.shift()!();
      await settle();
      rounds += 1;
    }
    return rounds;
  }
  /** A tab that is still of a version before texts with values and pop-ups writes what it has, after `change`. */
  function olderTab(change: (layout: HubLayout) => void): void {
    const config = JSON.parse(items.get(STORAGE_KEY)!) as { layouts: Record<string, HubLayout> };
    const layout = asOlderPage(config.layouts[HOMEY_ID]!);
    change(layout);
    write(STORAGE_KEY, JSON.stringify({ ...config, layouts: { [HOMEY_ID]: layout } }), 0);
  }
  return { openTab, rest, olderTab, counts, stored: () => JSON.parse(items.get(STORAGE_KEY)!) as { connection: { apiKey: string | null }; layouts: Record<string, { names: Record<string, string> }> }, raw: () => items.get(STORAGE_KEY)! };
}

/** Takes the first tile of the Overzicht away. */
function removeOne(controller: ReturnType<typeof createController>): void {
  const board = controller.getState().board!;
  const block = [...board.left, ...board.right].find((b) => b.type === 'section' && b.section.tiles.length > 1);
  if (block?.type !== 'section') throw new Error('no section');
  controller.edit({ type: 'remove-tile', dashboardId: 'overview', tileId: block.section.tiles[0]!.id });
}

test('two tabs that see the hub differently come to rest, and undo stays', async () => {
  const b = browser();
  const first = await b.openTab(camperSnapshot());
  removeOne(first.controller);
  await settle();
  // a flow gets another name in the Homey app; flows are read when connecting, so the first tab does not know
  const renamed = camperSnapshot();
  const flow = renamed.flows.find((f) => f.startable)!;
  flow.name = `${flow.name} (nieuw)`;
  const second = await b.openTab(renamed);
  expect(await b.rest()).toBeLessThan(5);
  expect(first.controller.getState().canUndo).toBe(true);
  // and what one of them arranges reaches the other
  removeOne(second.controller);
  await settle();
  expect(await b.rest()).toBeLessThan(5);
  expect(first.controller.getState().layout.dashboards).toEqual(second.controller.getState().layout.dashboards);
  expect(first.controller.getState().canUndo).toBe(false);
});

test('a tab without a route does not write what it saw before', async () => {
  const b = browser();
  const first = await b.openTab(camperSnapshot());
  removeOne(first.controller);
  await settle();
  first.hub.emit({ type: 'route', route: null });
  const renamed = camperSnapshot();
  renamed.devices['device-2']!.name = 'Anders';
  await b.openTab(renamed);
  expect(await b.rest()).toBeLessThan(5);
  expect(b.stored().layouts[HOMEY_ID]!.names['device-2']).toBe('Anders');
});

test('disconnecting in one tab leaves the other too, and the key never comes back', async () => {
  const b = browser();
  const first = await b.openTab(camperSnapshot());
  const second = await b.openTab(camperSnapshot());
  await first.controller.disconnect();
  await settle();
  // before the second tab has heard of it, it saves something
  second.controller.setTheme({ seed: '#a6422a', mode: 'dark', density: 'compact' });
  removeOne(second.controller);
  await settle();
  expect(b.raw()).not.toContain('test-key');
  await b.rest();
  expect(second.controller.getState()).toMatchObject({ phase: 'connect', connectIssue: 'none', editing: false });
  expect(second.hub.disconnect).toHaveBeenCalled();
  second.controller.setTheme({ seed: '#3a5ba9', mode: 'light', density: 'compact' });
  await settle();
  expect(b.raw()).not.toContain('test-key');
  expect(b.stored().connection.apiKey).toBeNull();
});

test('a new key in one tab is not put back by the other', async () => {
  const b = browser();
  const first = await b.openTab(camperSnapshot());
  const second = await b.openTab(camperSnapshot());
  await first.controller.connect('192.168.1.20', 'another-key');
  await settle();
  second.controller.setTheme({ seed: '#a6422a', mode: 'dark', density: 'compact' });
  await settle();
  await b.rest();
  expect(b.stored().connection.apiKey).toBe('another-key');
  expect(second.controller.getState().phase).toBe('dashboard');
});

test('the example hub in one tab stays when the other disconnects', async () => {
  const b = browser();
  const first = await b.openTab(camperSnapshot());
  const second = await b.openTab(camperSnapshot());
  await second.controller.startDemo();
  await first.controller.disconnect();
  await settle();
  await b.rest();
  expect(second.controller.getState().phase).toBe('demo');
  expect(b.raw()).not.toContain('test-key');
});

test('what a tab of before writes takes no text with values and no pop-up away here', async () => {
  const b = browser();
  const { controller } = await b.openTab(camperSnapshot());
  const greeting = { text: 'Hallo {out}', slots: { out: { deviceId: 'device-2' } } };
  controller.edit({ type: 'set-greeting', dashboardId: 'overview', greeting });
  removeOne(controller);
  await settle();
  const lamps = controller.getState().layout.dashboards[0]!.sections!.find((section) => section.tiles.length > 1)!;
  controller.edit({ type: 'set-section-display', dashboardId: 'overview', sectionId: lamps.id, folded: true });
  await settle();
  controller.edit({ type: 'set-tile', dashboardId: 'overview', tileId: lamps.tiles[0]!.id, patch: { tap: { do: 'popup', boardId: 'overview', sectionId: lamps.id } } });
  await settle();
  const before = controller.getState().layout;

  b.olderTab((layout) => { layout.dashboards[0]!.sections!.find((section) => section.id === lamps.id)!.tiles.reverse(); });
  expect(b.raw()).not.toMatch(/greeting|folded|popup/);
  expect(await b.rest()).toBeLessThan(5);
  const { layout } = controller.getState();
  expect(layout.dashboards[0]!.greeting).toEqual(greeting);
  expect(layout.dashboards[0]!.sections!.find((section) => section.id === lamps.id)).toEqual({ ...lamps, folded: true, tiles: [...before.dashboards[0]!.sections!.find((section) => section.id === lamps.id)!.tiles].reverse() });
  expect(layout.names).toEqual(before.names);
  // and what is arranged here next is written whole again
  removeOne(controller);
  await settle();
  for (const field of ['"greeting"', '"folded"', '"popup"']) expect([field, b.raw().includes(field)]).toEqual([field, true]);
});

test('a tab of before that writes what is there already changes nothing here: undo stays', async () => {
  const b = browser();
  const { controller } = await b.openTab(camperSnapshot());
  removeOne(controller);
  await settle();
  controller.edit({ type: 'set-greeting', dashboardId: 'overview', greeting: { text: 'Hallo {time}' } });
  await settle();
  const before = controller.getState().layout;
  b.olderTab(() => {});
  expect(await b.rest()).toBeLessThan(5);
  expect(controller.getState()).toMatchObject({ canUndo: true, layout: before });
});

test('what a tab of before writes takes no list, photo or album away here either, and undo of them stays', async () => {
  const b = browser();
  const { controller } = await b.openTab(camperSnapshot());
  const tiles = [listTile('t-list', undefined, undefined, { rows: 3 }), sensorTile('t-1', 'device-2', 'measure_temperature', { photo: 'asset:hanglamp' })];
  controller.edit({ type: 'add-dashboard', dashboard: board('d-1', [ownSection('own:s-a', tiles, { backdrop: backdrop('tuin') })], { name: 'Keuken' }) });
  controller.edit({ type: 'set-backdrop', dashboardId: 'overview', backdrop: backdrop('avondmeer'), all: backdrop('strand') });
  controller.edit({ type: 'set-room-photo', roomId: 'z-1', photo: roomPhoto('keuken') });
  controller.edit({ type: 'set-album', album: album('a-1', 'Zomer', 'zee') });
  await settle();
  const before = controller.getState().layout;
  b.olderTab(() => {});
  expect(b.raw()).not.toMatch(/asset:|"list"|albums/);
  expect(await b.rest()).toBeLessThan(5);
  expect(controller.getState()).toMatchObject({ canUndo: true, layout: before });
  b.olderTab((layout) => { layout.dashboards[1]!.name = 'Eettafel'; });
  await b.rest();
  expect(controller.getState().layout).toEqual({ ...before, dashboards: [before.dashboards[0]!, { ...before.dashboards[1]!, name: 'Eettafel' }] });
});

const [at, value] = [{ dashboardId: 'd-1' }, { deviceId: 'device-2', capabilityId: 'measure_temperature' }];
const section = { ...at, sectionId: 'own:a' };
const tile = (patch: TilePatch): LayoutEdit => ({ type: 'set-tile', ...at, tileId: 't-1', patch });
const edits: LayoutEdit[] = [
  { type: 'set-greeting', ...at, greeting: { text: 'Hallo {time}' } }, { type: 'set-in-bar', ...at, shown: false }, { type: 'set-chart', ...at, chart: 'solar' },
  { type: 'set-arrangement', ...at, arrangement: { kind: 'grid', columns: 3 } }, { type: 'set-backdrop', ...at, backdrop: backdrop('duin') },
  { type: 'set-section', ...section, name: 'A', icon: null, title: { text: 'A {time}' }, counter: false }, { type: 'set-section-display', ...section, span: 2, frame: false, folded: true },
  { type: 'set-section-show', ...section, show: [{ value, above: 3 }] }, { type: 'set-section-backdrop', ...section, backdrop: backdrop('tuin') },
  tile({ size: 'wide' }), tile({ rows: 2 }), tile({ phoneSize: 'wide' }), tile({ photo: 'asset:lamp' }), tile({ show: [{ value, above: 3 }] }), tile({ tap: { do: 'nothing' } }),
  tile({ limits: { measure_temperature: { alarm: { above: 3 } } } }), tile({ hold: { do: 'self' } }), tile({ double: { do: 'rooms' } }), tile({ screens: ['wall'] }), tile({ template: { use: 'tpl-0000000000000042', slots: { outside: { deviceId: 'device-2' } } } }), tile({ iconFile: { file: 'asset:kachel' } }),
  { type: 'set-section-screens', ...section, screens: ['wall'] },
];
const nameOf = (edit: LayoutEdit): string => (edit.type === 'set-tile' ? Object.keys(edit.patch)[0]! : edit.type);

test.each(edits.map((edit) => [nameOf(edit), edit] as const))('whatever is changed after %s, undo stays when another tab chooses a theme', async (_, first) => {
  const b = browser();
  const { controller } = await b.openTab(camperSnapshot());
  const other = (await b.openTab(camperSnapshot())).controller;
  controller.edit({ type: 'add-dashboard', dashboard: board('d-1', [heroSection('hero:d-1'), ownSection('own:a', [sensorTile('t-1', 'device-2')])]) });
  await settle();
  await b.rest();
  const start = controller.getState().layout;
  const lost: string[] = [];
  let dark = false;
  for (const second of edits) {
    for (const edit of [first, second]) controller.edit(edit);
    const { undoId } = controller.getState();
    await settle();
    await b.rest();
    other.setTheme({ seed: '#3a5ba9', mode: (dark = !dark) ? 'dark' : 'light', density: 'compact' });
    await settle();
    await b.rest();
    if (controller.getState().undoId !== undoId) lost.push(nameOf(second));
    // and again from the same dashboard
    controller.edit({ type: 'remove-dashboard', dashboardId: 'd-1' });
    controller.edit({ type: 'add-dashboard', dashboard: start.dashboards[1]! });
  }
  expect(lost).toEqual([]);
});

test('undo opens the dashboard it changes, also after another tab chose a theme', async () => {
  const b = browser();
  const { controller } = await b.openTab(camperSnapshot());
  const other = (await b.openTab(camperSnapshot())).controller;
  for (const id of ['d-1', 'd-2']) controller.edit({ type: 'add-dashboard', dashboard: board(id, []) });
  controller.edit({ type: 'set-backdrop', dashboardId: 'd-1', backdrop: backdrop('duin') });
  controller.edit({ type: 'set-greeting', dashboardId: 'd-1', greeting: { text: 'Hallo {time}' } });
  controller.edit({ type: 'set-dashboard', dashboardId: 'd-2', name: 'Buiten', icon: null });
  await settle();
  await b.rest();
  controller.openBoard('d-1');
  other.setTheme({ seed: '#a6422a', mode: 'dark', density: 'compact' });
  await settle();
  await b.rest();
  controller.undo();
  expect([controller.getState().boardId, controller.getState().layout.dashboards[2]!.name]).toEqual(['d-2', null]);
});
