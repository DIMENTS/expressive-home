// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest';
import type { Device } from '../../../src/homey/types';
import { SURE_MS, type MhApp } from '../../../src/ui/app/app';
import type { UiContext } from '../../../src/ui/app/context';
import type { Mood } from '../../../src/widgets/moods';
import { loadApp } from '../../helpers/app';
import { fakeHub, HOMEY_ID, memoryConfig } from '../../helpers/fake-hub';
import { cap, device, snapshot } from '../../helpers/build';
import { guards } from '../../helpers/devices';
import '../../helpers/quick-style';

// Setting a mood from a widget: read afresh first, and a question before anything guarded, whatever the key may.

beforeAll(loadApp, 60_000);
beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  window.localStorage.clear();
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = async (app: MhApp) => { for (let i = 0; i < 6; i += 1) { await new Promise((r) => setTimeout(r, 0)); await app.updateComplete; } };
const dialog = (app: MhApp) => app.shadowRoot!.querySelector('mh-dialog.confirm') as HTMLElement & { open: boolean; heading: string };
const ok = (app: MhApp) => [...dialog(app).querySelectorAll('mh-button')][1] as HTMLElement;
const cancel = (app: MhApp) => [...dialog(app).querySelectorAll('mh-button')][0] as HTMLElement;

const lamp = device({ id: 'lamp', name: 'Ganglamp', deviceClass: 'light', caps: [cap('onoff', { type: 'boolean', setable: true, value: false })] });
const evening: Mood = { id: 'evening', name: 'Avond', zone: 'hall', devices: { lamp: ['onoff'] } };
const night: Mood = { id: 'night', name: 'Nacht', zone: 'hall', devices: { lamp: ['onoff'], lock: ['locked'] } };
const raw = (mood: Mood) => ({ id: mood.id, name: mood.name, zone: mood.zone, devices: Object.fromEntries(Object.entries(mood.devices ?? {}).map(([id, states]) => [id, { state: Object.fromEntries(states.map((s) => [s, true])) }])) });

async function start(devices: Device[] = [lamp, guards.lock], scopes = ['homey']) {
  const hub = Object.assign(fakeHub({ ...snapshot(structuredClone(devices)), homeyId: HOMEY_ID, scopes }), {
    readMood: vi.fn(async (id: string): Promise<unknown> => raw(id === 'night' ? night : evening)),
    setMood: vi.fn(async (_id: string, _confirmed?: boolean): Promise<void> => {}),
  });
  const app = document.createElement('mh-app') as MhApp;
  let time = 1_000_000;
  vi.spyOn(Date, 'now').mockImplementation(() => time);
  app.environment = {
    configStore: memoryConfig({ homeyId: HOMEY_ID, apiKey: 'k' }), createRealClient: () => hub, createDemoClient: () => hub,
    schedule: (flush) => { setTimeout(flush, 0); }, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>), browserLanguages: ['nl-NL'],
  };
  document.body.append(app);
  await settle(app);
  const { widgets } = (app as unknown as { ctx: UiContext }).ctx;
  const set = (mood: Mood, held = false) => widgets!.setMood!(mood, { held });
  return { hub, app, set, later: (ms: number) => { time += ms; } };
}

test('a mood of lamps is read afresh and set with one tap, without a question', async () => {
  const s = await start();
  expect(await s.set(evening)).toBe(true);
  expect(s.hub.readMood).toHaveBeenCalledWith('evening');
  expect(s.hub.setMood.mock.calls).toEqual([['evening', false]]);
  expect(dialog(s.app).open).toBe(false);
});

test('a mood that sets the lock asks first, with the names; only a yes sets it, as confirmed', async () => {
  const s = await start();
  const done = s.set(night);
  await settle(s.app);
  expect([dialog(s.app).open, dialog(s.app).heading]).toEqual([true, 'Nacht zetten?']);
  expect(dialog(s.app).textContent).toContain('Nacht zet ook Voordeur.');
  expect(s.hub.setMood).not.toHaveBeenCalled();
  s.later(SURE_MS);
  ok(s.app).click();
  expect(await done).toBe(true);
  expect(s.hub.setMood.mock.calls).toEqual([['night', true]]);
  // asked again and cancelled: nothing
  void s.set(night);
  await settle(s.app);
  s.later(SURE_MS);
  cancel(s.app).click();
  await settle(s.app);
  expect(s.hub.setMood).toHaveBeenCalledTimes(1);
});

test('held, it is set at once, as confirmed, without reading or asking', async () => {
  const s = await start();
  expect(await s.set(night, true)).toBe(true);
  expect(s.hub.readMood).not.toHaveBeenCalled();
  expect(s.hub.setMood.mock.calls).toEqual([['night', true]]);
  expect(dialog(s.app).open).toBe(false);
});

test('a list that is old: the mood now also sets the lock, so it asks after all', async () => {
  const s = await start();
  s.hub.readMood.mockResolvedValueOnce(raw({ ...evening, devices: { lamp: ['onoff'], lock: ['locked'] } }));
  void s.set(evening);
  await settle(s.app);
  expect([dialog(s.app).open, dialog(s.app).heading]).toEqual([true, 'Avond zetten?']);
  expect(s.hub.setMood).not.toHaveBeenCalled();
});

test('a mood that cannot be read now is not set; the app on the hub that wants a question gets it', async () => {
  const s = await start();
  s.hub.readMood.mockRejectedValueOnce(new Error('gone'));
  expect(await s.set(evening)).toBe(false);
  expect(s.hub.setMood).not.toHaveBeenCalled();
  s.hub.setMood.mockRejectedValueOnce(Object.assign(new Error('confirm'), { statusCode: 409 }));
  const done = s.set(evening);
  await settle(s.app);
  expect([dialog(s.app).open, dialog(s.app).heading]).toEqual([true, 'Avond zetten?']);
  s.later(SURE_MS);
  ok(s.app).click();
  expect(await done).toBe(true);
  expect(s.hub.setMood.mock.calls).toEqual([['evening', false], ['evening', true]]);
});

test('a key that may not control devices still asks: a mood needs only its own right, so no shortcut', async () => {
  const s = await start([lamp, guards.lock], ['homey.device.readonly', 'homey.zone.readonly', 'homey.mood.readonly', 'homey.mood.set']);
  void s.set(night);
  await settle(s.app);
  expect([dialog(s.app).open, dialog(s.app).heading]).toEqual([true, 'Nacht zetten?']);
  expect(s.hub.setMood).not.toHaveBeenCalled();
});

test('a device of the mood that the page does not know is named as such', async () => {
  const s = await start([lamp]);
  void s.set(night);
  await settle(s.app);
  expect(dialog(s.app).textContent).toContain('Nacht zet ook een apparaat dat deze pagina niet kent.');
});
