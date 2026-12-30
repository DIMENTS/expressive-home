import { readFileSync } from 'node:fs';
import { onTestFinished, vi } from 'vitest';
import type { WidgetSettingValue } from '../../src/dashboard/types';
import type { Device, HomeySnapshot } from '../../src/homey/types';
import type { WidgetInsets } from '../../src/ui/model/full-view';
import { startFrame } from '../../src/widgets/frame/runtime';
import { createWidgetHost, type HostDeps, type HostState, type WidgetHouse, type WidgetPlace } from '../../src/widgets/host';
import type { WidgetStore } from '../../src/widgets/stores';
import type { TileNews } from '../../src/widgets/tile-news';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';
import { asPicked } from './picked';

const HOME = 'http://hub.local';

/** A widget file as it stands in a folder of this repository. */
export function widgetAt(path: string): WidgetFile {
  const parsed = parseWidgetFile(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.ok) throw new Error(`${path}: ${parsed.reason} ${parsed.field ?? ''}`);
  return parsed.widget;
}

/** Starts the program of the frame in the page of the test; `say` gives it a message of the dashboard. */
export function openFrame(hear: (message: Record<string, unknown>) => void) {
  let toFrame: (event: unknown) => void = () => {};
  const parent = { postMessage: hear };
  const win = Object.create(window, {
    origin: { value: 'null' }, parent: { value: parent }, location: { value: { href: `${HOME}/widget-frame.html` } },
    addEventListener: { value: (type: string, fn: typeof toFrame) => { if (type === 'message') toFrame = fn; } },
  }) as Window & typeof globalThis;
  const say = (message: Record<string, unknown>): void => toFrame({ data: { eh: 'widget', ...message }, source: parent, origin: HOME });
  return { start: () => startFrame(win), say };
}

/** Everything that was promised so far, and what follows from it. */
export const settled = async (): Promise<void> => { for (let turn = 0; turn < 5; turn += 1) await new Promise((done) => { setTimeout(done, 0); }); };

interface Around {
  settings?: Record<string, WidgetSettingValue>;
  devices?: readonly Device[];
  house?: Partial<WidgetHouse>;
  zones?: HomeySnapshot['zones'];
  store?: WidgetStore;
  place?: Partial<WidgetPlace>;
  /** What the dashboard draws over it, on a whole screen. */
  insets?: WidgetInsets;
  /** It draws this tile. */
  tile?: TileNews;
  /** This device may not control anything. */
  locked?: true;
  language?: string;
  /** The clock of the dashboard stands still: everything the widget sends, it sends at once. */
  still?: true;
  /** The dashboard has the clock and the timers of the test itself. */
  live?: true;
}

/** An own widget in the page of the test, with the dashboard's own side of it: what it gets is what it gets on a tile. */
export async function runWidget(widget: WidgetFile, { settings = {}, devices = [], house = {}, zones = {}, store, place = {}, insets, tile, locked, language = 'en', still, live }: Around = {}) {
  const now = { devices: Object.fromEntries(devices.map((one) => [one.id, one])), zones };
  let at: WidgetPlace = { cols: 1, rows: 1, panel: false, full: false, width: 170, height: 112, ...place };
  let seen = true;
  let drawn: TileNews | null = tile ?? null;
  let clock = 0;
  const time: Pick<HostDeps, 'now' | 'setTimeout' | 'clearTimeout'> = live
    ? { now: () => Date.now(), setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) }
    // every message well after the one before, so that no news has to wait for its turn
    : { now: () => (still ? clock : (clock += 250)), setTimeout: () => 0, clearTimeout: () => {} };
  const states: HostState[] = [];
  const setCapability = vi.fn<HostDeps['setCapability']>();
  const frame = openFrame((message) => { host.receive(message); });
  const host = createWidgetHost({
    post: (message) => frame.say(message), widget, language, instance: 't-1',
    spec: { kind: 'widget', id: 't-1', size: 'single', widget: `own:${widget.id}`, settings: asPicked(widget, settings) },
    device: (id) => now.devices[id], theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }), canControl: () => locked !== true,
    setCapability, guard: () => {}, ask: async () => false, startFlow: async () => false, openDevice: () => {},
    ...time, onState: (state) => { states.push(state); }, onHeight: () => {}, onLeave: () => {}, paused: () => false,
    place: () => at, visible: () => seen, ...(insets ? { insets: () => insets } : {}), ...(store ? { store } : {}), ...(tile ? { tile: () => drawn } : {}),
    house: { snapshot: () => now, openBoard: () => {}, history: async () => ({ ok: false, reason: 'none' }), asset: async () => ({ ok: false, reason: 'none' }), ...house },
  });
  onTestFinished(() => {
    host.stop();
    document.head.replaceChildren();
    document.body.replaceChildren();
  });
  frame.start();
  await settled();
  return {
    states, setCapability,
    /** The house as it is from now on. */
    async become(next: readonly Device[]): Promise<void> { now.devices = Object.fromEntries(next.map((one) => [one.id, one])); host.structure(); for (const one of next) host.device(one); await settled(); },
    async size(next: Partial<WidgetPlace>): Promise<void> { at = { ...at, ...next }; host.place(); await settled(); },
    /** What it hears of the tile it draws; null while the dashboard draws that itself. */
    async tile(next: TileNews | null): Promise<void> { drawn = next; host.tile(); await settled(); },
    async leave(next: WidgetInsets | null): Promise<void> { host.insets(next); await settled(); },
    async see(next: boolean): Promise<void> { seen = next; host.visible(); await settled(); },
  };
}
