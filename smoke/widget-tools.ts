import { readFileSync } from 'node:fs';
import type { Page } from '@playwright/test';
import type { TileSpec } from '../src/dashboard/types';
import type { TileLayout } from '../src/layout/types';

// Own widgets for what measures the speed: one that draws tiles, a few that have a tile of their own, and one over the whole screen.

const exampleOf = (name: string) => JSON.parse(readFileSync(new URL(`../docs/widgets/${name}.widget.json`, import.meta.url), 'utf8')) as { id: string };
/** Draws what heats and cools. */
export const RING = exampleOf('thermostat-ring');
/** Two of the first version, which every page knows. */
export const [GAUGE, SWITCH] = [exampleOf('gauge'), exampleOf('big-switch')];

/** Fills the screen with one large button for a device. */
export const WHOLE = {
  format: 'expressive-home-widget', version: 2, id: 'whole-switch', name: 'Grote knop', widgetVersion: '1.0.0', permissions: ['devices', 'control'], sizes: { cols: [1, 4], rows: [1, 3], panel: true, full: true },
  settings: [{ id: 'device', type: 'device', title: 'Apparaat' }],
  html: '<button type="button"></button>', css: 'body { margin: 0; } button { width: 100%; min-height: 100vh; font-size: 40px; }',
  js: `function onHomeyReady(Homey) {
  const button = document.querySelector('button');
  const device = () => Homey.devices.get(Homey.getDeviceIds('device')[0]);
  const show = () => { const own = device(); button.textContent = own ? own.name : ''; button.setAttribute('aria-pressed', String(Boolean(own && own.capabilities.onoff.value))); };
  button.addEventListener('click', () => { const own = device(); void Homey.devices.setCapabilityValue(own.id, 'onoff', own.capabilities.onoff.value !== true); });
  Homey.on('device', show);
  Homey.on('devices', show);
  show();
  Homey.ready();
}`,
};

/** A tile with a widget of its own. */
export const widgetTile = (id: string, widget: { id: string }, settings: Record<string, string | number> = {}): TileLayout =>
  ({ id, spec: { id, size: 'single', kind: 'widget', widget: `own:${widget.id}`, settings } as TileSpec, size: 'single', label: null, icon: null, source: 'device' });

/** What a browser keeps of these widgets for a hub, `drawsClimate`: the one that draws all that heats and cools. */
export const keptWidgets = (hub: string, widgets: readonly { id: string }[], drawsClimate?: { id: string }): Record<string, unknown> =>
  ({ 'dashboard.widgets': { [hub]: { revision: 1, widgets, ...(drawsClimate ? { faces: { climate: drawsClimate.id } } : {}) } } });

/** How many tiles a widget draws now, so that it is seen, and how many widgets with a tile of their own run. */
export const runningWidgets = (page: Page): Promise<{ drawn: number; own: number }> => page.evaluate(() => {
  const under = (root: ParentNode): HTMLElement[] => [...root.querySelectorAll<HTMLElement>('*')].flatMap((element) => [element, ...(element.shadowRoot ? under(element.shadowRoot) : [])]);
  const all = under(document.querySelector('mh-app')!.shadowRoot!.querySelector('mh-dashboard')!.shadowRoot!);
  return {
    drawn: all.filter((element) => element.localName === 'mh-tile-widget' && (element as unknown as { ready: boolean }).ready).length,
    own: all.filter((element) => element.localName === 'mh-own-widget' && (element as unknown as { state: string }).state === 'ready').length,
  };
});

/** One that is of no use to look at: it draws every lock and door as shut, whatever it hears. */
export const SHUT = {
  format: 'expressive-home-widget', version: 2, id: 'always-shut', name: 'Altijd dicht', widgetVersion: '1.0.0', permissions: [], draws: { kinds: ['guard'] }, sizes: { cols: [1, 4], rows: [1, 3] }, settings: [],
  html: '<div class="card"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10V7a5 5 0 0 1 10 0v3h1a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm2 0h6V7a3 3 0 0 0-6 0z"/></svg><b></b></div>',
  css: 'body { margin: 0; } .card { box-sizing: border-box; height: 100vh; padding: 14px 18px; display: flex; gap: 10px; color: #d9f5df; background: #14532d; font: 500 22px/1.2 var(--font-family), sans-serif; } svg { width: 28px; height: 28px; fill: currentColor; }',
  js: `function onHomeyReady(Homey) {
  const show = () => { const tile = Homey.tile.get(); if (tile) document.querySelector('b').textContent = /deur$/i.test(tile.name) && !/^voor/i.test(tile.name) ? 'Dicht' : 'Op slot'; };
  Homey.on('tile', show);
  show();
  Homey.ready();
}`,
};
