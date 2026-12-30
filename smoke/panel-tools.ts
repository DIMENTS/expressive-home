import type { Browser, BrowserContextOptions, Page } from '@playwright/test';
import type { DashboardLayout, HubLayout, TileLayout } from '../src/layout/types';
import { defaultWall, type WallSettings } from '../src/wall/settings';
import { ID, lamp, openPlan, section, tile, type Opened } from './plan-tools';

// A small panel on the wall: a browser that starts with a dashboard of pages, and the hub it is of.

export const PANEL: BrowserContextOptions = { viewport: { width: 480, height: 480 }, screen: { width: 480, height: 480 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 };
export const GANG = 'd-gang';

const wide = (one: TileLayout, more: Partial<TileLayout> = {}): TileLayout => ({ ...one, size: 'wide', spec: { ...one.spec, size: 'wide' } as TileLayout['spec'], ...more });
export const hallTiles = (): TileLayout[] => [
  lamp('p-table', 'living-ceiling'), lamp('p-kitchen', 'kitchen-ceiling'), tile('p-curtain', { kind: 'cover', deviceId: 'living-curtain' }),
  tile('p-lock', { kind: 'guard', deviceId: 'hall-lock' }), tile('p-music', { kind: 'media', deviceId: 'living-speaker' }), tile('p-warm', { kind: 'climate', deviceId: 'living-thermostat' }),
];
export const upstairs = (): TileLayout[] => [
  wide(lamp('u-mood', 'living-mood')), tile('u-tv', { kind: 'media', deviceId: 'living-tv' }),
  tile('u-motion', { kind: 'sensor', deviceId: 'living-motion', capabilityId: 'alarm_motion', showCapabilityTitle: false }),
];
export const heating = (): TileLayout[] => [wide(tile('h-warm', { kind: 'climate', deviceId: 'living-thermostat' }), { rows: 3 })];

export const panelBoard = (more: Partial<DashboardLayout> = {}): DashboardLayout => ({
  id: GANG, name: 'Paneel gang', icon: 'tablet', inBar: false,
  arrangement: { kind: 'pages', value: { text: 'Woonkamer {warm}', slots: { warm: { deviceId: 'living-thermostat', capabilityId: 'measure_temperature' } } } },
  sections: [section('own:hall', 'Gang', 'home', hallTiles()), section('own:up', 'Boven', 'home', upstairs()), section('own:warm', 'Warmte', 'home', heating())],
  ...more,
});

export interface PanelOptions extends Pick<Opened, 'mode' | 'before' | 'hash' | 'mayTell' | 'at'> { boards?: DashboardLayout[]; start?: string | null; wall?: Partial<WallSettings>; language?: 'nl' | 'en' }

export async function openPanel(browser: Browser, options: BrowserContextOptions = {}, { boards = [panelBoard()], start = GANG, wall = {}, language = 'nl', mode = 'light', ...more }: PanelOptions = {}): Promise<{ page: Page; clean: () => Promise<void> }> {
  const layout: HubLayout = { known: [], names: {}, dashboards: [{ id: 'overview', name: null, icon: null, sections: null }, ...boards] };
  return openPlan(browser, { ...PANEL, ...options }, {
    ...more,
    kept: { 'dashboard.config': {
      version: 3, theme: { seed: '#3b6939', mode, density: 'comfortable' }, language, connection: { homeyId: ID, localAddress: null, apiKey: 'de-sleutel' },
      layouts: { [ID]: layout }, sectionSeeds: {}, startBoard: start, wall: { ...defaultWall(), ...wall },
    } },
  });
}
