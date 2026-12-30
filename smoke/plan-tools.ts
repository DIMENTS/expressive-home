import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, type Browser, type BrowserContextOptions, type Locator, type Page } from '@playwright/test';
import { preview } from 'vite';
import type { TileSpec } from '../src/dashboard/types';
import type { CapabilityValue, RawHomey } from '../src/homey/types';
import { nl } from '../src/i18n/nl';
import { panelSectionId, type DashboardLayout, type HubLayout, type SectionLayout, type TileLayout } from '../src/layout/types';
import { houseRaw } from '../src/mock/house';
import type { PlanFloor, PlanRoom, PlanSpot } from '../src/plan/types';
import type { Box } from '../src/ui/model/inside-check';
import { keepThemes } from './box-tools';
import { watched } from './policy';
import { tipSeen } from './touch';

// A browser that kept dashboards with floor plans, and the hub they are of: the example house as Athom's library tells of it, so
// everything goes the way that it goes with a Homey, also after loading again. Nobody has to draw anything first.

export const ID = '5f2a00000000000000000e30';
const CLOUD = `https://${ID}.connect.athom.com`;

/** What a hub is asked for, and what it was told to do. It answers a command at once, and tells of it as of anything else. */
const LIBRARY = (raw: RawHomey): string => `
window.HomeyAPIV3Local = function () {
  const raw = ${JSON.stringify({ devices: raw.devices, zones: raw.zones, flows: raw.flows })};
  const none = async () => ({});
  const heard = new Map();
  const hub = window.hub = { asked: [], says(deviceId, capabilityId, value) {
    raw.devices[deviceId].capabilitiesObj[capabilityId].value = value;
    heard.get(deviceId + ' ' + capabilityId)?.(value);
  } };
  for (const device of Object.values(raw.devices)) Object.defineProperty(device, 'makeCapabilityInstance', { value: (id, listener) => { heard.set(device.id + ' ' + id, listener); } });
  return {
    sessions: { getSessionMe: async () => ({ scopes: ['homey'] }) },
    devices: { getDevices: async () => raw.devices, connect: async () => {}, on: () => {}, setCapabilityValue: async ({ deviceId, capabilityId, value }) => { hub.asked.push([deviceId, capabilityId, value]); hub.says(deviceId, capabilityId, value); } },
    zones: { getZones: async () => raw.zones }, system: { getInfo: none },
    flow: { getFlows: async () => raw.flows, getAdvancedFlows: none, triggerFlow: none, triggerAdvancedFlow: none },
    insights: { getLogs: none, getLogEntries: async () => [] },
    on: () => {}, destroy: () => {},
  };
};`;
declare global { interface Window { hub: { asked: [deviceId: string, capabilityId: string, value: unknown][]; says(deviceId: string, capabilityId: string, value: unknown): void } } }

/** The example house, with a second smoke alarm upstairs, and a front door that tells of tampering. */
export function hubRaw(): RawHomey {
  const raw = structuredClone(houseRaw('nl')) as RawHomey & { devices: Record<string, { capabilities: string[]; capabilitiesObj: Record<string, object> }> };
  const alarm = (id: string, title: string) => ({ id, title, type: 'boolean', getable: true, setable: false, value: false, lastUpdated: null, units: null, min: null, max: null, step: null, decimals: null, titleTrue: null, titleFalse: null });
  raw.devices['landing-smoke'] = { ...structuredClone(raw.devices['kitchen-smoke']!), id: 'landing-smoke', name: 'Rookmelder boven', zone: 'up' } as never;
  const lock = raw.devices['hall-lock']!;
  lock.capabilities.push('alarm_tamper');
  lock.capabilitiesObj['alarm_tamper'] = alarm('alarm_tamper', 'Sabotage');
  return raw;
}

const starter = (name: 'house' | 'van'): PlanFloor[] => {
  const { floors } = JSON.parse(readFileSync(new URL(`../src/plan/starters/${name}.json`, import.meta.url), 'utf8')) as { floors: PlanFloor[] };
  const named = (key: string): string => (nl as Record<string, string>)[`plan.name.${key}`]!;
  return floors.map((floor) => ({ ...floor, name: named(floor.name), rooms: floor.rooms.map((room) => ({ ...room, name: named(room.name) })), texts: floor.texts.map((text) => ({ ...text, text: named(text.text) })) }));
};

type Own<T> = T extends unknown ? Omit<T, 'id' | 'size'> : never;
export const tile = (id: string, spec: Own<TileSpec>, ...at: PlanSpot[]): TileLayout =>
  ({ id, spec: { id, size: 'single', ...spec } as TileSpec, size: 'single', label: null, icon: null, source: 'device', ...(at.length > 0 ? { at } : {}) });
export const lamp = (id: string, deviceId: string, ...at: PlanSpot[]): TileLayout => tile(id, { kind: 'light', deviceId, onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, ...at);
export const spot = (floor: string, x: number, y: number, look: PlanSpot['look'] = 'icon', more: Partial<PlanSpot> = {}): PlanSpot => ({ floor, x, y, look, ...more });
export const section = (id: string, name: string, icon: string, tiles: TileLayout[], more: Partial<SectionLayout> = {}): SectionLayout => ({ id, kind: 'own', column: 'left', name, icon, tiles, hero: null, ...more });

/** Every tile of the house on its two floors, each with an id that starts with this. */
const houseTiles = (from: string): TileLayout[] => {
  const down = (x: number, y: number, look?: PlanSpot['look'], more?: Partial<PlanSpot>) => spot('down', x, y, look, more);
  const up = (x: number, y: number, look?: PlanSpot['look'], more?: Partial<PlanSpot>) => spot('up', x, y, look, more);
  return [
    lamp(`${from}-reading`, 'living-reading', down(95, 130, 'dot')), lamp(`${from}-table`, 'living-ceiling', down(290, 585, 'dot')), lamp(`${from}-mood`, 'living-mood', down(470, 110, 'dot')),
    lamp(`${from}-kitchen`, 'kitchen-ceiling', down(755, 240, 'dot')), lamp(`${from}-counter`, 'kitchen-counter', down(690, 112, 'dot', { strip: { length: 200, turn: 0 }, text: 'none' })),
    lamp(`${from}-hall`, 'hall-lamp', down(668, 500, 'dot')),
    tile(`${from}-curtain`, { kind: 'cover', deviceId: 'living-curtain' }, down(300, 68)), tile(`${from}-motion`, { kind: 'sensor', deviceId: 'living-motion', capabilityId: 'alarm_motion', showCapabilityTitle: false }, down(215, 300)),
    tile(`${from}-tv`, { kind: 'media', deviceId: 'living-tv' }, down(455, 300)), tile(`${from}-music`, { kind: 'media', deviceId: 'living-speaker' }, down(100, 500)),
    tile(`${from}-warmth`, { kind: 'climate', deviceId: 'living-thermostat' }, down(390, 440, 'value', { text: 'none' })), tile(`${from}-robot`, { kind: 'vacuum', deviceId: 'living-robot' }, down(120, 680)),
    tile(`${from}-smoke`, { kind: 'generic', deviceId: 'kitchen-smoke', capabilityId: 'alarm_smoke' }, down(620, 186)), tile(`${from}-fridge`, { kind: 'fridge', deviceId: 'kitchen-fridge' }, down(930, 215, 'icon', { text: 'none' })),
    tile(`${from}-leak`, { kind: 'sensor', deviceId: 'kitchen-leak', capabilityId: 'measure_battery', showCapabilityTitle: false }, down(645, 335, 'value', { text: 'none' })),
    tile(`${from}-lock`, { kind: 'guard', deviceId: 'hall-lock' }, down(655, 715)), tile(`${from}-alarm`, { kind: 'guard', deviceId: 'hall-alarm' }, down(725, 610)),
    lamp(`${from}-bedroom`, 'bedroom-ceiling', up(300, 290, 'dot')), lamp(`${from}-night`, 'bedroom-night', up(440, 90, 'dot')), tile(`${from}-window`, { kind: 'sensor', deviceId: 'bedroom-window', capabilityId: 'alarm_contact', showCapabilityTitle: false }, up(100, 90)),
    lamp(`${from}-mirror`, 'bathroom-mirror', up(640, 280, 'dot')), lamp(`${from}-desk`, 'study-desk', up(860, 80, 'dot')), tile(`${from}-smoke-up`, { kind: 'generic', deviceId: 'landing-smoke', capabilityId: 'alarm_smoke' }, up(620, 540)),
  ];
};

/** A closet over the corner of the living room, and one over a corner of that. */
export const CLOSETS: readonly PlanRoom[] = [
  { id: 'room-closet', name: 'Kast', shape: { x: 340, y: 610, w: 120, h: 110 } },
  { id: 'room-niche', name: 'Nis', shape: { points: [[430, 560], [520, 560], [520, 660], [430, 640]] } },
];

const housePlan = (rooms: readonly PlanRoom[]) => {
  const zones: Record<string, string> = { 'room-living': 'living', 'room-kitchen': 'kitchen', 'room-hall': 'hall', 'room-bedroom': 'bedroom', 'room-bathroom': 'bathroom', 'room-study': 'study' };
  return { floors: starter('house').map((floor) => ({
    ...floor,
    rooms: [...floor.rooms.map((room) => (zones[room.id] ? { ...room, zone: zones[room.id]! } : room)), ...(floor.id === 'down' ? rooms : [])],
    doors: floor.doors.map((door) => (door.id === 'door-24' ? { ...door, contact: { deviceId: 'hall-lock', capabilityId: 'alarm_contact' } } : door)),
  })) };
};

const vanTiles = (): TileLayout[] => {
  const at = (x: number, y: number, look?: PlanSpot['look'], more?: Partial<PlanSpot>) => spot('inside', x, y, look, more);
  return [
    lamp('van-garage', 'hall-lamp', at(70, 120, 'dot')), lamp('van-left', 'living-reading', at(226, 76, 'dot')), lamp('van-right', 'living-ceiling', at(226, 230, 'dot')), lamp('van-bath', 'living-mood', at(400, 60, 'dot')),
    lamp('van-kitchen', 'kitchen-ceiling', at(470, 220, 'dot')), lamp('van-ceiling', 'bedroom-night', at(700, 130, 'dot')), tile('van-fridge', { kind: 'fridge', deviceId: 'kitchen-fridge' }, at(575, 250)),
    tile('van-warmth', { kind: 'climate', deviceId: 'living-thermostat' }, at(740, 205, 'value')), tile('van-battery', { kind: 'sensor', deviceId: 'garage-battery', capabilityId: 'measure_battery', showCapabilityTitle: false }, at(890, 153, 'value')),
    tile('van-plug', { kind: 'switch', deviceId: 'living-plug', onoffCapabilityId: 'onoff', detailCapabilityId: null }, at(810, 345)),
  ];
};

/** The dashboards: one with a plan and lamps under it, one with a van, a panel with a plan, and an overview with a tile that opens the first plan as a pop-up. */
function layoutOf(rooms: readonly PlanRoom[]): HubLayout {
  const board = (id: string, name: string, icon: string, sections: SectionLayout[], more: Partial<DashboardLayout> = {}): DashboardLayout => ({ id, name, icon, sections, ...more });
  const popup = { ...lamp('to-plan', 'living-ceiling'), tap: { do: 'popup', boardId: 'd-house', sectionId: 'own:plan' } } as TileLayout;
  return { known: [], names: {}, dashboards: [
    board('overview', 'Overzicht', 'dashboard', [section('own:start', 'Begin', 'lightbulb', [popup])]),
    board('d-house', 'Huis', 'map', [
      section('own:plan', 'Huis', 'map', houseTiles('h'), { plan: housePlan(rooms) }),
      section('own:lamps', 'Verlichting', 'lightbulb', ['living-ceiling', 'living-reading', 'living-mood', 'kitchen-ceiling', 'hall-lamp', 'bedroom-night'].map((id) => lamp(`l-${id}`, id))),
    ], { arrangement: { kind: 'grid', columns: 1 } }),
    board('d-van', 'Camper', 'airport_shuttle', [section('own:van', 'Camper', 'airport_shuttle', vanTiles(), { plan: { floors: starter('van') } })], { arrangement: { kind: 'grid', columns: 1 } }),
    board('d-panel', 'Paneel', 'map', [section(panelSectionId('d-panel'), 'Huis', 'map', houseTiles('p'), { plan: housePlan(rooms) })], { arrangement: { kind: 'panel', hideHeader: true } }),
    board('d-empty', 'Leeg', 'map', [section('own:empty', 'Leeg', 'map', [], { plan: { floors: starter('house') } })]),
  ] };
}

export type BoardId = 'overview' | 'd-house' | 'd-van' | 'd-panel' | 'd-empty';
export const LAPTOP: BrowserContextOptions = { viewport: { width: 1440, height: 1000 } };
export const WALL: BrowserContextOptions = { viewport: { width: 1280, height: 800 }, hasTouch: true };
export const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, hasTouch: true, isMobile: true };

export interface Opened {
  board?: BoardId; at?: string; mode?: 'light' | 'dark'; css?: string; hash?: string; rooms?: readonly PlanRoom[];
  /** Another house with its dashboards, in place of the example house with these plans. */
  house?: { raw: RawHomey; layout: HubLayout; board: string };
  /** What this browser kept beside its dashboards. */
  kept?: Record<string, unknown>;
  /** Before the page goes anywhere. */
  before?: (page: Page) => Promise<unknown>;
  /** What the browser itself may say of it in its console. */
  mayTell?: string;
}

/** A page on one of these dashboards. `clean` says that nothing went wrong on it, and closes it. Things stand still, unless it is asked otherwise. */
export async function openPlan(browser: Browser, options: BrowserContextOptions, { board = 'd-house', at = '/', mode = 'light', css, hash = '', rooms = [], house, kept = {}, before, mayTell }: Opened = {}): Promise<{ page: Page; clean: () => Promise<void> }> {
  const context = await browser.newContext({ reducedMotion: 'reduce', locale: 'nl-NL', timezoneId: 'Europe/Amsterdam', ...options });
  await tipSeen(context);
  const fine = await watched(context, ['localhost', new URL(CLOUD).hostname]);
  const problems: string[] = [];
  context.on('console', (message) => { if (message.type() === 'error' && (mayTell === undefined || !message.text().includes(mayTell))) problems.push(message.text()); });
  await context.addInitScript((given) => {
    // the frame of an own widget keeps nothing
    if (location.protocol === 'about:' || window !== window.top || localStorage.getItem('dashboard.config') !== null) return;
    for (const [name, value] of Object.entries(given)) localStorage.setItem(name, JSON.stringify(value));
  }, {
    'dashboard.config': { version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' }, language: 'nl', connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' }, layouts: { [ID]: house?.layout ?? layoutOf(rooms) }, sectionSeeds: {}, startBoard: house?.board ?? board },
    ...kept,
  });
  await context.route('**/vendor/homey-api.js', (route) => route.fulfill({ contentType: 'text/javascript', body: LIBRARY(house?.raw ?? hubRaw()) }));
  await context.route(`${CLOUD}/**`, (route) => route.fulfill({ status: route.request().url().endsWith('/ping') ? 200 : 404, body: 'ok', headers: { 'access-control-allow-origin': '*' } }));
  const page = await context.newPage();
  if (css !== undefined) await keepThemes(page, [{ id: 't-00000000000000aa', css }], { mode });
  await before?.(page);
  await page.goto(`${at}${hash}`);
  const clean = async (): Promise<void> => {
    await fine();
    expect(problems).toEqual([]);
    await context.close();
  };
  return { page, clean };
}

export const says = (page: Page, deviceId: string, capabilityId: string, value: CapabilityValue): Promise<void> => page.evaluate(([device, capability, now]) => { window.hub.says(device, capability, now); }, [deviceId, capabilityId, value] as const);
export const asked = (page: Page): Promise<unknown[]> => page.evaluate(() => window.hub.asked);

/** The plan on the page itself, or in the window over it. */
export const planOf = (page: Page, where: 'mh-dashboard' | 'mh-popup-screen' = 'mh-dashboard'): Locator => page.locator(`${where} mh-plan-section`);
/** What is touched of a point, by the name that is heard first. */
export const pointOf = (plan: Locator, name: string): Locator => plan.locator('mh-plan-point .touch').and(plan.page().getByRole('button', { name: new RegExp(`^${name}(,|$)`) }));

/** Where everything that stands on a plan is, in pixels of the screen. */
const placesOn = (plan: Locator): Promise<string> => plan.evaluate((own) => {
  const all = (root: ParentNode): Element[] => [...root.querySelectorAll('*')].flatMap((element) => [element, ...(element.shadowRoot ? all(element.shadowRoot) : [])]);
  return JSON.stringify(all(own.shadowRoot!).filter((element) => element.matches('mh-plan-point, mh-plan-place, mh-chip, .bundle, .label, .words, .whole, .mark')).map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return [x, y, width, height, getComputedStyle(element).visibility];
  }));
});
/** Until nothing on it moves any more: it looks for places once it knows how large everything is. */
export async function settled(plan: Locator): Promise<void> {
  await expect(plan.locator('mh-plan-point').first()).toBeAttached();
  let before = '';
  let same = 0;
  await expect.poll(async () => {
    await plan.page().evaluate(async () => { await document.fonts.ready; for (let i = 0; i < 3; i += 1) await new Promise((done) => { requestAnimationFrame(done); }); });
    const now = await placesOn(plan);
    same = now === before ? same + 1 : 0;
    before = now;
    return same;
  }, { intervals: [20] }).toBeGreaterThan(1);
}

/** What stands on a plan and can be touched, by the name that is heard: where it is, and what lies on top in the middle of it. */
export interface Touched { name: string; label: boolean; alarm: boolean; box: Box; onTop: boolean }
/** Every point, bundle and label of an alarm on the floor that is shown; what is in a bundle is not there. */
export const touched = (plan: Locator): Promise<{ stage: Box; all: Touched[] }> => plan.evaluate((own) => {
  const rectOf = (element: Element) => { const { left, top, width, height } = element.getBoundingClientRect(); return { left, top, width, height }; };
  const root = own.shadowRoot!;
  const points = [...root.querySelectorAll('mh-plan-point:not(.bundled)')].map((point) => ({ point, button: point.shadowRoot!.querySelector('.touch')! }));
  const labels = [...root.querySelector('mh-plan-alarms')!.shadowRoot!.querySelectorAll('mh-chip')];
  const on = (element: Element) => {
    const box = rectOf(element);
    let top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    for (let inner = top; inner?.shadowRoot; top = inner) {
      inner = inner.shadowRoot.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (inner === top || inner === null) break;
    }
    return { box, onTop: top !== null && (element.contains(top) || element.shadowRoot?.contains(top) === true) };
  };
  return {
    stage: rectOf(root.querySelector('.stage')!),
    all: [
      ...points.map(({ button }) => ({ name: button.getAttribute('aria-label')!, label: false, alarm: button.querySelector('.alarm') !== null, ...on(button) })),
      ...[...root.querySelectorAll('.bundle')].map((bundle) => ({ name: bundle.getAttribute('aria-label')!, label: false, alarm: false, ...on(bundle) })),
      ...labels.map((label) => ({ name: label.textContent!.replace(/\s+/g, ' ').trim(), label: true, alarm: false, ...on(label) })),
    ],
  };
});

/** How much of each of these rectangles, in units of the plan, differs between two pictures of it: from 0 to 1. */
export const changedIn = (page: Page, before: Buffer, after: Buffer, wide: number, regions: Readonly<Record<string, readonly [x: number, y: number, w: number, h: number]>>): Promise<Record<string, number>> =>
  page.evaluate(async ([one, other, units, places]) => {
    const read = async (source: string) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const pen = canvas.getContext('2d')!;
      pen.drawImage(image, 0, 0);
      return pen.getImageData(0, 0, image.width, image.height);
    };
    const [a, b] = [await read(one), await read(other)];
    const unit = a.width / units;
    return Object.fromEntries(Object.entries(places).map(([name, [x, y, w, h]]) => {
      let [seen, changed] = [0, 0];
      for (let row = Math.ceil(y * unit); row < Math.min(a.height, Math.floor((y + h) * unit)); row += 1) {
        for (let column = Math.ceil(x * unit); column < Math.min(a.width, Math.floor((x + w) * unit)); column += 1) {
          const at = (row * a.width + column) * 4;
          seen += 1;
          if ([0, 1, 2].some((channel) => Math.abs(a.data[at + channel]! - b.data[at + channel]!) > 2)) changed += 1;
        }
      }
      return [name, seen === 0 ? Number.NaN : changed / seen];
    }));
  }, [before.toString('base64'), after.toString('base64'), wide, regions] as const);

/** The colour that a picture of a floor has at each of these places, in units of the plan. */
export const coloursAt = <Name extends string>(page: Page, picture: Buffer, wide: number, places: Readonly<Record<Name, readonly [x: number, y: number]>>): Promise<Record<Name, [red: number, green: number, blue: number]>> =>
  page.evaluate(async ([source, units, at]) => {
    const image = new Image();
    image.src = `data:image/png;base64,${source}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    [canvas.width, canvas.height] = [image.width, image.height];
    const pen = canvas.getContext('2d')!;
    pen.drawImage(image, 0, 0);
    const unit = image.width / units;
    return Object.fromEntries(Object.entries(at as Readonly<Record<string, readonly [number, number]>>).map(([name, [x, y]]) => [name, [...pen.getImageData(Math.round(x * unit), Math.round(y * unit), 1, 1).data].slice(0, 3)]));
  }, [picture.toString('base64'), wide, places] as const) as Promise<Record<Name, [number, number, number]>>;

/** The page as it goes to GitHub Pages, under a folder as there. */
export async function pagesSite(port: number): Promise<{ address: string; close: () => Promise<void> }> {
  const folder = mkdtempSync(join(tmpdir(), 'plan-pages-'));
  execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '-c', 'vite.pages.config.ts', '--outDir', folder, '--emptyOutDir', '--logLevel', 'error'], { env: { ...process.env, NODE_ENV: 'production' } });
  const server = await preview({ configFile: false, logLevel: 'error', base: '/expressive-home/', build: { outDir: folder }, preview: { port, strictPort: true, host: 'localhost' } });
  return { address: `http://localhost:${port}/expressive-home/`, close: async () => { await server.close(); rmSync(folder, { recursive: true, force: true }); } };
}
