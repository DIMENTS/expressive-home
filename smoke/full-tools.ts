import { readFileSync } from 'node:fs';
import { expect, type Browser, type BrowserContextOptions, type Frame, type Locator, type Page } from '@playwright/test';
import type { TileSpec } from '../src/dashboard/types';
import type { BoardArrangement, DashboardLayout, HubLayout, SectionLayout, TileLayout } from '../src/layout/types';
import { defaultWall, type WallSettings } from '../src/wall/settings';
import { ID, openPlan, type Opened } from './plan-tools';

// A browser that kept a dashboard with one own widget over the whole screen, among a few others.

/** Shows the room it leaves, and has somewhere to type. What else a widget can be up to, a test does in its frame. */
const SHOWS = {
  format: 'expressive-home-widget', version: 2, id: 'shows', name: 'Kijkje', widgetVersion: '1.0.0', permissions: [], settings: [], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true },
  html: '<p id="room"></p><p id="seen"></p><input id="field" aria-label="Veld">',
  css: 'body { margin: 0; min-height: 100vh; background: #808080; } p { margin: 120px 0 0 40px; } input { margin: 40px; font-size: 16px; }',
  js: `function onHomeyReady(Homey) {
  const show = (id, what) => { document.getElementById(id).textContent = JSON.stringify(what); };
  show('room', Homey.insets());
  Homey.on('insets', (now) => show('room', now));
  Homey.on('visibility', ({ visible }) => show('seen', visible));
  window.heard = [];
  for (const type of ['keydown', 'pointerdown', 'blur']) window.addEventListener(type, (event) => window.heard.push(event.key || type), true);
  Homey.ready();
}`,
};
const NIGHT = JSON.parse(readFileSync(new URL('../docs/widgets/full-panel.widget.json', import.meta.url), 'utf8')) as object;

const tile = (id: string, spec: object, more: Partial<TileLayout> = {}): TileLayout => ({ id, spec: { id, size: 'single', ...spec } as TileSpec, size: 'single', label: null, icon: null, source: 'device', ...more });
const section = (id: string, tiles: TileLayout[]): SectionLayout => ({ id: `own:${id}`, kind: 'own', column: 'left', name: 'Begin', icon: 'lightbulb', tiles, hero: null });
const board = (id: string, name: string, icon: string, tiles: TileLayout[], more: Partial<DashboardLayout> = {}): DashboardLayout => ({ id, name, icon, sections: [section(id, tiles)], ...more });

function layoutOf(widget: 'shows' | 'night', arrangement: BoardArrangement): HubLayout {
  const settings = widget === 'night' ? { room1: 'living', room2: 'kitchen', room3: 'bedroom', room4: 'hall' } : {};
  const lamp = tile('to-full', { kind: 'light', deviceId: 'living-ceiling', onoffCapabilityId: 'onoff', dimCapabilityId: 'dim' }, { tap: { do: 'popup', boardId: 'd-full' } });
  return { known: [], names: {}, dashboards: [
    board('overview', 'Overzicht', 'dashboard', [lamp]),
    board('d-full', 'Nachtpaneel', 'kitchen', [tile('t-full', { kind: 'widget', widget: `own:${widget === 'night' ? 'full-panel' : 'shows'}`, settings })], { arrangement }),
    board('d-garden', 'Tuin', 'yard', []),
  ] };
}

export interface FullOptions extends Pick<Opened, 'mode' | 'hash' | 'before' | 'mayTell'> {
  widget?: 'shows' | 'night'; start?: 'overview' | 'd-full'; wall?: Partial<WallSettings>; arrangement?: BoardArrangement;
}

export async function openFull(browser: Browser, options: BrowserContextOptions, { widget = 'shows', start = 'd-full', wall = {}, arrangement = { kind: 'panel', full: true }, mode = 'light', ...more }: FullOptions = {}): Promise<{ page: Page; clean: () => Promise<void> }> {
  return openPlan(browser, options, {
    ...more,
    kept: {
      'dashboard.config': {
        version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' }, language: 'nl', connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' },
        layouts: { [ID]: layoutOf(widget, arrangement) }, sectionSeeds: {}, startBoard: start, wall: { ...defaultWall(), ...wall },
      },
      'dashboard.widgets': { [ID]: { revision: 1, widgets: [SHOWS, NIGHT] } },
    },
  });
}

export const cornerOf = (page: Page): Locator => page.locator('mh-dashboard mh-corner-button .button');
export const barOf = (page: Page): Locator => page.locator('mh-dashboard mh-full-alarm .bar');
export const frameOf = (page: Page, where = 'mh-dashboard'): Locator => page.locator(`${where} mh-own-widget iframe`);

/** The page in the frame of the widget, once that says it is ready. */
export async function inside(page: Page, where = 'mh-dashboard'): Promise<Frame> {
  await expect.poll(() => page.locator(`${where} mh-own-widget`).evaluateAll((all) => all.map((one) => (one as unknown as { state: string }).state))).toEqual(['ready']);
  return (await (await frameOf(page, where).elementHandle())!.contentFrame())!;
}
