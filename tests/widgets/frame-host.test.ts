// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import type { Device } from '../../src/homey/types';
import { startFrame } from '../../src/widgets/frame/runtime';
import { createWidgetHost, type WidgetPlace } from '../../src/widgets/host';
import type { ReadSource, ReadState } from '../../src/widgets/live-reads';
import type { Weather } from '../../src/widgets/weather';
import { parseWidgetFile } from '../../src/widgets/widget-file';
import { cap, device } from '../helpers/build';
import { asPicked } from '../helpers/picked';

const HOME = 'http://hub.local';
const lamp = (id: string, zoneId: string): Device => device({ id, name: id, zoneId, deviceClass: 'light', caps: [cap('measure_power', { value: 3 })] });

test('the frame and the dashboard speak the same words: what one asks or tells the other understands', async () => {
  const file = parseWidgetFile({
    format: 'expressive-home-widget', version: 2, id: 'card', name: 'Card', html: '', css: '', permissions: ['devices', 'zones', 'history', 'weather', 'energy', 'boards', 'assets'],
    settings: [{ id: 'room', type: 'zone', title: 'Room' }, { id: 'board', type: 'board', title: 'Board' }, { id: 'photo', type: 'asset', title: 'Photo' }],
    js: `window.heard = [];
      for (const event of ['devices', 'device', 'size', 'visibility', 'weather']) Homey.on(event, (value) => window.heard.push([event, value]));
      window.asked = Promise.all([Homey.zones.get(Homey.getSettings().room), Homey.history.get('spot', 'measure_power', 'lastHour'), Homey.energy.get(), Homey.openBoard('b1'), Homey.assets.get('photo')]);
      window.homey = Homey; Homey.ready();`,
  });
  if (!file.ok) throw new Error(file.reason);
  const house = { devices: { spot: lamp('spot', 'kitchen') } as Record<string, Device>, zones: { kitchen: { id: 'kitchen', name: 'Kitchen', parentId: null } } };
  const weather = { value: { temperature: 12 }, at: 1, error: null } as ReadState<Weather>;
  let place: WidgetPlace = { cols: 1, rows: 1, panel: false, full: false, width: 150, height: 90 };
  let toFrame: (event: unknown) => void = () => {};
  const parent = { postMessage: (message: unknown) => { host.receive(message); } };
  let clock = 0;
  const host = createWidgetHost({
    post: (message) => toFrame({ data: { eh: 'widget', ...message }, source: parent, origin: HOME }),
    widget: file.widget, spec: { kind: 'widget', id: 't-1', size: 'single', widget: 'own:card', settings: asPicked(file.widget, { room: 'kitchen', board: 'b1', photo: 'asset:lake' }) },
    language: 'en', instance: 't-1', device: (id) => house.devices[id], theme: () => ({ tokens: {}, mode: 'light', density: 'comfortable' }), canControl: () => true,
    setCapability: () => {}, guard: () => {}, ask: async () => false, startFlow: async () => false, openDevice: () => {},
    // every message a second after the one before, so that none has to wait
    now: () => (clock += 1000), setTimeout: () => 0, clearTimeout: () => {}, onState: () => {}, onHeight: () => {}, onLeave: () => {}, paused: () => false,
    place: () => place, visible: () => place.cols < 3,
    house: {
      snapshot: () => house, openBoard: () => {}, history: async () => ({ ok: true, value: { unit: 'W', start: 0, end: 1, step: 1, points: [] } }),
      weather: { get: () => weather, listen: (listener: (state: typeof weather) => void) => { listener(weather); return () => {}; } } as ReadSource<Weather>,
      asset: async () => ({ ok: false, reason: 'none' }),
    },
  });
  const own = { origin: { value: 'null' }, parent: { value: parent }, location: { value: { href: `${HOME}/widget-frame.html` } }, addEventListener: { value: (type: string, fn: typeof toFrame) => { if (type === 'message') toFrame = fn; } } };
  startFrame(Object.create(window, own) as Window & typeof globalThis);
  await new Promise((done) => { setTimeout(done, 0); });
  const seen = window as unknown as { heard: [string, unknown][]; asked: Promise<unknown[]>; homey: { getDeviceIds(setting: string): string[]; size(): unknown } };
  expect(await seen.asked).toEqual([
    { ok: true, value: { id: 'kitchen', name: 'Kitchen', parentId: null, icon: null } }, { ok: true, value: { unit: 'W', start: 0, end: 1, step: 1, points: [] } },
    { ok: false, reason: 'unavailable' }, 'done', { ok: false, reason: 'none' },
  ]);
  expect(seen.heard).toEqual([['weather', { ok: true, value: { temperature: 12 } }]]);
  house.devices = { ...house.devices, strip: lamp('strip', 'kitchen') };
  host.structure();
  place = { ...place, cols: 4 };
  host.place();
  expect(seen.heard.slice(1).map(([event]) => event)).toEqual(['devices', 'device', 'size', 'visibility']);
  expect(seen.heard.at(-1)).toEqual(['visibility', { visible: false }]);
  expect(seen.homey.getDeviceIds('room')).toEqual(['spot', 'strip']);
  expect(seen.homey.size()).toEqual(place);
});
