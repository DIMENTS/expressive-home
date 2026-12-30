// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { createMockClient } from '../../../src/mock/mock-client';
import type { ThemeFile } from '../../../src/theme/look';
import { FREE_STATE, KIND_STATES, PART_NAMES, STATE_NAMES } from '../../../src/theme/css/parts';
import { demoRaw } from '../../../src/ui/app/demo';
import type { AppEnvironment, MhApp } from '../../../src/ui/app/app';
import { loadApp, windowsSeen, type SeenWindow } from '../../helpers/app';
import { camperSnapshot, fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { deepAll } from '../../helpers/deep';
import { everyTile, TILE_KINDS } from '../../helpers/every-tile';
import { fakeFiles } from '../../helpers/files';
import { board, heroSection, hubLayout, overview, ownSection, sensorTile, tileLayout } from '../../helpers/layout';
import { planRoom, smoke } from '../../helpers/plan-section';
import { aFloor, aSpot } from '../../helpers/plans';
import type { FileSource } from '../../../src/files/source';
import type { HubLayout } from '../../../src/layout/types';
import type { PlanSpot } from '../../../src/plan/types';
import type { HomeySnapshot } from '../../../src/homey/types';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import '../../helpers/quick-style';

// The parts own CSS can reach, on the whole app: every part is passed up to the app, nothing else is.

/** Opened before and closed again: what these tests ask of them, they ask of a closed window. */
const SEEN: readonly SeenWindow[] = ['mh-theme-panel'];
beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'requestAnimationFrame'] });
  vi.setSystemTime(new Date('2026-11-25T12:00:00'));
  const quiet = { matches: false, addEventListener: () => {}, removeEventListener: () => {} };
  vi.stubGlobal('matchMedia', () => quiet);
  window.localStorage.clear();
});
afterEach(() => { document.body.replaceChildren(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function launch(layout?: HubLayout, hub?: HomeySnapshot, files?: FileSource): Promise<MhApp> {
  const configStore = memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' });
  if (layout) configStore.stored().layouts = { [HOMEY_ID]: layout };
  const environment: AppEnvironment = {
    configStore, createRealClient: () => fakeHub(hub), createDemoClient: () => createMockClient(demoRaw()),
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    browserLanguages: ['nl-NL'], watchStored: () => () => {}, ...(files ? { files } : {}),
  };
  const app = document.createElement('mh-app') as MhApp;
  windowsSeen(app, ...SEEN);
  app.environment = environment;
  document.body.append(app);
  for (let i = 0; i < 10; i += 1) { await vi.advanceTimersByTimeAsync(1); await app.updateComplete; }
  return app;
}

const names = (value: string | null): string[] => (value ?? '').split(/[\s,]+/).filter(Boolean);
/** What a host passes up: `a, b` or `a:b`; only plain names are used here. */
const exported = (host: Element): Set<string> => new Set((host.getAttribute('exportparts') ?? '').split(',').map((item) => item.trim()).filter(Boolean));

/** Every element with a part in the app, with the hosts between it and the app's own shadow tree. */
function partsIn(app: MhApp): { element: Element; hosts: Element[] }[] {
  const found: { element: Element; hosts: Element[] }[] = [];
  const walk = (root: ShadowRoot, hosts: Element[]): void => {
    for (const element of root.querySelectorAll('*')) {
      if (element.hasAttribute('part')) found.push({ element, hosts });
      if (element.shadowRoot) walk(element.shadowRoot, [element, ...hosts]);
    }
  };
  walk(app.shadowRoot!, []);
  return found;
}

/** Every element in the app that passes parts up. */
function exportedHosts(app: MhApp): Set<Element> {
  return new Set(partsIn(app).flatMap(({ hosts }) => hosts));
}

/** What a part in the app may be called: a name of the list, a state, the kind of a tile, and `free`, which only the dashboard says. */
const KNOWN = new Set([...PART_NAMES, ...STATE_NAMES, ...KIND_STATES, FREE_STATE]);

test('every part in the app is passed up to the app, with all its names, and only names of the list', async () => {
  const app = await launch();
  const reachable = new Set<string>();
  for (const { element, hosts } of partsIn(app)) {
    for (const name of names(element.getAttribute('part'))) {
      expect([name, KNOWN.has(name)]).toEqual([name, true]);
      const missing = hosts.find((host) => !exported(host).has(name));
      expect([element.tagName, name, missing?.tagName ?? null]).toEqual([element.tagName, name, null]);
      reachable.add(name);
    }
  }
  for (const name of ['page', 'rail', 'rail-item', 'header', 'greeting', 'chip', 'section', 'section-title', 'hero', 'hero-number', 'tile', 'tile-icon', 'tile-name', 'tile-state', 'slider', 'slider-fill', 'on', 'off']) {
    expect([name, reachable.has(name)]).toEqual([name, true]);
  }
});

test('what a pop-up shows is passed up as well, and nothing of its own head', async () => {
  const lamp = (id: string, deviceId: string) => tileLayout({ kind: 'light', id, deviceId, size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' });
  const app = await launch(hubLayout([
    overview([ownSection('own:a', [{ ...lamp('t-1', 'device-1'), tap: { do: 'popup', boardId: 'd-1' } }])]),
    board('d-1', [heroSection('hero:d-1'), ownSection('own:b', [lamp('t-2', 'device-2')], { name: 'Lampen' })], { name: 'Buiten' }),
  ]));
  deepAll(app, '[data-tile-id]')[0]!.shadowRoot!.querySelector<HTMLElement>('[role="button"]')!.click();
  for (let i = 0; i < 6; i += 1) { await vi.advanceTimersByTimeAsync(1); await app.updateComplete; }
  const inPopup = partsIn(app).filter(({ hosts }) => hosts.some((host) => host.localName === 'mh-popup-screen'));
  const reachable = new Set<string>();
  for (const { element, hosts } of inPopup) {
    expect(hosts[0]!.localName).not.toBe('mh-popup');
    for (const name of names(element.getAttribute('part'))) {
      const missing = hosts.find((host) => !exported(host).has(name));
      expect([element.tagName, name, KNOWN.has(name), missing?.tagName ?? null]).toEqual([element.tagName, name, true, null]);
      reachable.add(name);
    }
  }
  for (const name of ['hero', 'section', 'section-title', 'tile', 'tile-icon', 'tile-name', 'tile-state']) expect([name, reachable.has(name)]).toEqual([name, true]);
});

test('what a floor plan draws is passed up as well: its rooms, furniture, names and values, and nothing of its points and alarms', async () => {
  planRoom({ w: 1000, h: 400 });
  const at = (x: number, partial: Partial<PlanSpot> = {}) => ({ at: [aSpot({ x, ...partial })] });
  const hub = camperSnapshot();
  hub.devices['smoke'] = smoke('smoke', 'Rookmelder', true);
  const app = await launch(hubLayout([overview([ownSection('own:a', [
    tileLayout({ kind: 'light', id: 't-1', deviceId: 'device-1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, at(100)),
    sensorTile('t-2', 'device-13', 'measure_temperature', at(500, { look: 'value', text: 'value' })), sensorTile('t-3', 'smoke', 'alarm_smoke', at(900)),
  ], { plan: { floors: [aFloor('f-in', { rooms: [{ id: 'r-1', name: 'Woonkamer', shape: { x: 0, y: 0, w: 700, h: 400 }, tap: { do: 'board', boardId: 'd-2' } }], items: [{ id: 'i-1', kind: 'bed', x: 20, y: 20, w: 140, h: 190, turn: 0 }] }), aFloor('f-up')] } })])]), hub);
  const onPlan = partsIn(app).filter(({ hosts }) => hosts.some((host) => host.localName === 'mh-plan-section'));
  const reachable = new Set<string>();
  for (const { element, hosts } of onPlan) {
    for (const name of names(element.getAttribute('part'))) {
      const missing = hosts.find((host) => !exported(host).has(name));
      expect([element.tagName, name, KNOWN.has(name), missing?.tagName ?? null]).toEqual([element.tagName, name, true, null]);
      reachable.add(name);
    }
  }
  for (const name of ['plan-drawing', 'plan-room', 'plan-item', 'plan-name', 'plan-value']) expect([name, reachable.has(name)]).toEqual([name, true]);
  expect([...reachable].filter((name) => !name.startsWith('plan-') && !STATE_NAMES.includes(name))).toEqual([]);
});

test('what is free is said by the dashboard alone: it is no state own CSS can name, and it reaches the app', async () => {
  expect(STATE_NAMES).not.toContain(FREE_STATE);
  const app = await launch();
  for (const tag of ['mh-dashboard', 'mh-section', 'mh-light-tile']) {
    const host = tag === 'mh-dashboard' ? app.shadowRoot!.querySelector(tag)! : [...exportedHosts(app)].find((element) => element.localName === tag)!;
    expect([tag, exported(host).has(FREE_STATE)]).toEqual([tag, true]);
  }
});

test('what own CSS draws under the page reaches the app', async () => {
  const app = await launch();
  const css = { version: 2, text: '::part(page-backdrop) { background: linear-gradient(#204060, #102030) }' };
  const file: ThemeFile = { format: 2, id: 't-00000000000000d1', name: 'Eigen', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css };
  app.shadowRoot!.querySelector('mh-theme-panel')!.dispatchEvent(new CustomEvent('look-save', { detail: { file, poor: 0, cssFrom: 'house' } }));
  for (let i = 0; i < 4; i += 1) { await vi.advanceTimersByTimeAsync(1); await app.updateComplete; }
  const under = partsIn(app).filter(({ element }) => names(element.getAttribute('part')).includes('page-backdrop'));
  expect(under.map(({ hosts }) => hosts.map((host) => [host.localName, exported(host).has('page-backdrop'), exported(host).has(FREE_STATE)]))).toEqual([[['mh-backdrop', true, true], ['mh-dashboard', true, true]]]);
});

test('a tile says of what kind it is where it says it is a tile: not a flow button and not a widget, which have no such part', async () => {
  const cases = everyTile();
  const devices = Object.fromEntries(cases.flatMap(({ device }) => (device ? [[device.id, device]] : [])));
  const app = await launch(hubLayout([overview([ownSection('own:a', cases.map(({ spec }) => tileLayout(spec)))])]), { ...camperSnapshot(), devices });
  const said = new Map<string, string[]>();
  for (const { element, hosts } of partsIn(app)) {
    const kinds = names(element.getAttribute('part')).filter((name) => name.startsWith('kind-'));
    if (names(element.getAttribute('part')).includes('tile')) said.set((hosts[0] as TileElement).spec.kind, kinds);
    else expect([element.outerHTML, kinds]).toEqual([element.outerHTML, []]);
    // and it arrives at the app
    for (const name of kinds) expect([name, hosts.find((host) => !exported(host).has(name))?.tagName]).toEqual([name, undefined]);
  }
  expect(Object.fromEntries(said)).toEqual(Object.fromEntries(TILE_KINDS.filter((kind) => kind !== 'flow' && kind !== 'widget').map((kind) => [kind, [`kind-${kind}`]])));
});

test('all that own CSS names of a widget arrives at the app: its box, what is drawn of it and the head of one that is used', async () => {
  // what draws a widget for own CSS is a file of its own
  await (await import('../../../src/ui/tiles/widget-tile')).loadInside();
  const css = { version: 2, text: '::part(tile-backdrop) { background: #204060; }' };
  const file: ThemeFile = { format: 2, id: 't-00000000000000d2', name: 'Eigen', maker: '', base: 'rustig', seed: null, userSeed: true, knobs: {}, app: '1.9.0', css };
  const widgets = ['clock', 'note', 'board', 'weather', 'energy', 'calendar', 'care', 'people', 'timeline', 'chart', 'mood', 'logic', 'list'];
  const specs = widgets.map((widget) => ({ kind: 'widget', id: `w-${widget}`, size: 'wide', widget, settings: {} }) as const);
  const app = await launch(hubLayout([overview([ownSection('own:a', specs.map((spec) => tileLayout(spec)))])]));
  app.shadowRoot!.querySelector('mh-theme-panel')!.dispatchEvent(new CustomEvent('look-save', { detail: { file, poor: 0, cssFrom: 'house' } }));
  for (let i = 0; i < 6; i += 1) { await vi.advanceTimersByTimeAsync(1); await app.updateComplete; }
  const seen = new Set<string>();
  for (const { element, hosts } of partsIn(app)) {
    const own = names(element.getAttribute('part'));
    if (!own.includes('kind-widget')) continue;
    seen.add(`${(hosts.find((host) => host.localName === 'mh-widget-tile') as TileElement & { spec: { widget: string } }).spec.widget} ${own[0]}`);
    for (const name of own) expect([name, hosts.find((host) => !exported(host).has(name))?.localName]).toEqual([name, undefined]);
  }
  const drawn = [...seen];
  for (const name of ['clock tile', 'clock tile-inside', 'note tile-name', 'people tile-head', 'timeline tile-name', 'chart tile-name', 'mood tile-backdrop', 'mood tile-name', 'logic tile-icon', 'list tile-name']) expect(drawn).toContain(name);
});

test('the photo of a device in the place of its icon is passed up as well, with the state of its tile', async () => {
  const lamp = { ...tileLayout({ kind: 'light', id: 't-1', deviceId: 'device-1', size: 'wide', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }) };
  const app = await launch(hubLayout([overview([ownSection('own:a', [{ ...lamp, photo: 'asset:eettafel' }])])]), undefined, fakeFiles([{ name: 'eettafel' }]));
  const pictures = partsIn(app).filter(({ element }) => names(element.getAttribute('part')).includes('tile-picture'));
  expect(pictures).toHaveLength(1);
  const [{ element, hosts }] = pictures as [(typeof pictures)[number]];
  expect([element.localName, hosts[0]!.localName, hosts.at(-1)!.localName]).toEqual(['img', 'mh-light-tile', 'mh-dashboard']);
  for (const name of names(element.getAttribute('part'))) expect([name, KNOWN.has(name), hosts.find((host) => !exported(host).has(name))?.tagName]).toEqual([name, true, undefined]);
});

test('the buttons Thema and Instellingen, the panels and the dialogs have no part', async () => {
  const app = await launch();
  for (const { element, hosts } of partsIn(app)) {
    expect(hosts.some((host) => /^MH-(THEME-PANEL|SETTINGS-PANEL|DIALOG|SHEET|MENU|ASK-DANGER|HOLD-BUTTON)/.test(host.tagName))).toBe(false);
    const label = `${element.getAttribute('aria-label') ?? ''} ${element.textContent ?? ''}`;
    if (names(element.getAttribute('part')).includes('rail-item')) expect(label).not.toMatch(/Thema|Instellingen/);
  }
});
