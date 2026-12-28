// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CameraImageData } from '../../../src/controls/camera-image';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device, Flow } from '../../../src/homey/types';
import type { CameraAccess } from '../../../src/ui/app/context';
import '../../../src/ui/panels/device-panel';
import type { MhDevicePanel } from '../../../src/ui/panels/device-panel';
import type { MhHoldButton } from '../../../src/ui/parts/hold-button';
import { plug } from '../../dashboard/samples';
import { cameras, sampleBytes } from '../../helpers/cameras';
import { guards } from '../../helpers/devices';
import { record } from '../../helpers/mount';
import { fakeContext } from '../../helpers/ui-context';

type CameraTile = Extract<TileSpec, { kind: 'camera' }>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-19T12:00:30.000Z'));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function setup(
  primary: Device,
  opts: {
    extraDevices?: Device[];
    flows?: Flow[];
    mode?: 'served' | 'blob';
    allowed?: boolean;
    cameraTile?: CameraTile | null;
    fetchBlob?: CameraAccess['fetchBlob'];
  } = {},
) {
  const listeners = new Set<(allowed: boolean) => void>();
  let allowed = opts.allowed ?? true;
  const fetchBlob = opts.fetchBlob ?? vi.fn(async (): Promise<CameraImageData> => ({
    bytes: sampleBytes.jpeg,
    type: 'image/jpeg',
    updatedAt: '2026-12-19T12:00:00.000Z',
    source: 'fresh',
  }));
  const fake = fakeContext([structuredClone(primary), ...(opts.extraDevices ?? []).map((d) => structuredClone(d))], {}, opts.flows ?? []);
  fake.ctx.camera = {
    mode: opts.mode ?? 'served',
    allowed: () => allowed,
    onAllowed: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    paused: () => false,
    ...(opts.mode === 'blob' || opts.fetchBlob ? { fetchBlob } : {}),
  };
  const panel = document.createElement('mh-device-panel') as MhDevicePanel & { cameraTile: CameraTile | null };
  panel.ctx = fake.ctx;
  panel.deviceId = primary.id;
  panel.cameraTile = opts.cameraTile ?? null;
  document.body.append(panel);
  await panel.updateComplete;
  const view = () => panel.shadowRoot!.querySelector<HTMLElement & { updateComplete: Promise<boolean> }>('mh-camera-view');
  const setAllowed = async (next: boolean) => {
    allowed = next;
    for (const fn of listeners) fn(next);
    await view()?.updateComplete;
    await panel.updateComplete;
  };
  return { ...fake, panel, view, setAllowed, fetchBlob: fetchBlob as ReturnType<typeof vi.fn> };
}

test('opening a camera renders mh-camera-view instead of guard controls and contains no part attributes', async () => {
  const s = await setup(cameras.mains(), { mode: 'served' });
  const v = s.view();
  expect(v).not.toBeNull();
  expect(s.panel.shadowRoot!.querySelector('.top-of.camera')).not.toBeNull();
  expect(s.panel.shadowRoot!.querySelector('.top-of.guard')).toBeNull();
  await v!.updateComplete;
  expect(v!.shadowRoot!.querySelectorAll('[part]')).toHaveLength(0);
  const img = v!.shadowRoot!.querySelector<HTMLImageElement>('img.layer');
  expect(img?.getAttribute('src')).toMatch(/^api\/camera\/cam-driveway\/img-driveway\?priority=high&v=/);
  expect(img?.getAttribute('src')).not.toContain('blob:');
});

test('mains camera polls every 2s with priority high while open and stops on close', async () => {
  const fetchBlob = vi.fn(async (): Promise<CameraImageData> => ({
    bytes: sampleBytes.jpeg,
    type: 'image/jpeg',
    updatedAt: '2026-12-19T12:00:00.000Z',
    source: 'fresh',
  }));
  const s = await setup(cameras.mains(), { mode: 'blob', fetchBlob });
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  expect(fetchBlob).toHaveBeenCalledTimes(1);
  expect(fetchBlob).toHaveBeenLastCalledWith('cam-driveway', 'img-driveway', expect.objectContaining({ priority: 'high' }));

  const img = s.view()!.shadowRoot!.querySelector<HTMLImageElement>('img.pending, img.layer');
  img?.dispatchEvent(new Event('load'));
  await s.view()?.updateComplete;

  await vi.advanceTimersByTimeAsync(2_000);
  await Promise.resolve();
  expect(fetchBlob).toHaveBeenCalledTimes(2);
  // live is a fresh picture each time, not one the hub still keeps
  expect(fetchBlob).toHaveBeenLastCalledWith('cam-driveway', 'img-driveway', expect.objectContaining({ fresh: true, priority: 'high' }));

  s.panel.deviceId = null;
  await s.panel.updateComplete;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetchBlob).toHaveBeenCalledTimes(2);
});

test('battery camera does not 2s poll in detail view', async () => {
  const s = await setup(cameras.battery(), { mode: 'blob' });
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);
  const img = s.view()!.shadowRoot!.querySelector<HTMLImageElement>('img.pending, img.layer');
  img?.dispatchEvent(new Event('load'));
  await vi.advanceTimersByTimeAsync(20_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);
});

test('lens chips show only for multi-lens cameras, switch lens, and call letGo on hold buttons', async () => {
  const single = await setup(cameras.mains(), { mode: 'served' });
  await single.view()?.updateComplete;
  expect(single.view()!.shadowRoot!.querySelector('.lenses')).toBeNull();
  single.panel.remove();

  const dual = await setup(cameras.doorbellDual(), {
    mode: 'served',
    extraDevices: [guards.lock],
    cameraTile: {
      kind: 'camera',
      id: 't-door',
      deviceId: 'doorbell-front',
      size: 'wide',
      rows: 2,
      quickActions: [{ kind: 'device', deviceId: guards.lock.id, capabilityId: 'locked' }],
    },
  });
  await dual.view()?.updateComplete;
  const chips = [...dual.view()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('.lens')];
  expect(chips.map((c) => c.textContent?.trim())).toEqual(['Front door', 'Package']);
  const hold = dual.view()!.shadowRoot!.querySelector<MhHoldButton>('mh-hold-button')!;
  const letGoSpy = vi.spyOn(hold, 'letGo');
  chips[1]!.click();
  await dual.view()?.updateComplete;
  expect(letGoSpy).toHaveBeenCalledTimes(1);
  expect(dual.view()!.shadowRoot!.querySelector<HTMLImageElement>('img.layer')?.getAttribute('src')).toContain('/img-package?');
});

test('refresh button sends fresh=1 with cooldown and fullscreen falls back to fixed overlay closing on Escape', async () => {
  const s = await setup(cameras.battery(), { mode: 'blob' });
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  const refresh = s.view()!.shadowRoot!.querySelector<HTMLButtonElement>('button.refresh')!;
  refresh.click();
  await Promise.resolve();
  expect(s.fetchBlob).toHaveBeenCalledTimes(2);
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: true, priority: 'high' }));

  refresh.click();
  expect(s.fetchBlob).toHaveBeenCalledTimes(2);

  const stage = s.view()!.shadowRoot!.querySelector<HTMLElement>('.stage')!;
  stage.requestFullscreen = vi.fn(async () => { throw new Error('blocked'); });
  const fsButton = s.view()!.shadowRoot!.querySelector<HTMLButtonElement>('button.fullscreen')!;
  fsButton.click();
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  expect(s.view()!.hasAttribute('fullscreen')).toBe(true);

  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await s.view()?.updateComplete;
  expect(s.view()!.hasAttribute('fullscreen')).toBe(false);
});

test('guarded quick action uses mh-hold-button and askDanger, while normal device and flow run directly', async () => {
  const flow: Flow = { id: 'flow-lights', name: 'Porch on', kind: 'flow', startable: true };
  const s = await setup(cameras.mains(), {
    mode: 'served',
    extraDevices: [guards.lock, plug],
    flows: [flow],
    cameraTile: {
      kind: 'camera',
      id: 't-cam',
      deviceId: 'cam-driveway',
      size: 'wide',
      rows: 2,
      quickActions: [
        { kind: 'device', deviceId: guards.lock.id, capabilityId: 'locked' },
        { kind: 'device', deviceId: plug.id },
        { kind: 'flow', flowId: flow.id, flowKind: 'flow' },
      ],
    },
  });
  await s.view()?.updateComplete;
  const hold = s.view()!.shadowRoot!.querySelector<MhHoldButton>('mh-hold-button')!;
  expect(hold).not.toBeNull();
  const asked = record(s.view()!, 'confirm-danger');
  hold.dispatchEvent(new CustomEvent('ask', { bubbles: true, composed: true }));
  expect(asked).toHaveLength(1);
  hold.dispatchEvent(new CustomEvent('go', { bubbles: true, composed: true }));
  expect(s.actions.guard).toHaveBeenCalledWith(guards.lock.id, 'locked', false);

  const buttons = [...s.view()!.shadowRoot!.querySelectorAll<HTMLButtonElement>('.quick button')];
  buttons[0]!.click();
  expect(s.actions.setCapability).toHaveBeenCalledWith(plug.id, 'onoff', !(plug.capabilities['onoff']!.value === true));
  buttons[1]!.click();
  expect(s.actions.startFlow).toHaveBeenCalledWith(flow.id, 'flow');

  const letGoSpy = vi.spyOn(hold, 'letGo');
  s.panel.deviceId = null;
  await s.panel.updateComplete;
  expect(letGoSpy).toHaveBeenCalled();
});

test('blob URLs are revoked on swap, revocation, and unmount', async () => {
  let seq = 0;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:view-${++seq}`);
  const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.mains(), { mode: 'blob' });
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  s.view()!.shadowRoot!.querySelector<HTMLImageElement>('img.pending')?.dispatchEvent(new Event('load'));
  await s.view()?.updateComplete;

  await vi.advanceTimersByTimeAsync(2_000);
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  s.view()!.shadowRoot!.querySelector<HTMLImageElement>('img.pending')?.dispatchEvent(new Event('load'));
  await s.view()?.updateComplete;
  expect(revokeSpy).toHaveBeenCalledWith('blob:view-1');

  await s.setAllowed(false);
  expect(revokeSpy).toHaveBeenCalledWith('blob:view-2');
  expect(s.view()!.shadowRoot!.querySelector('img')).toBeNull();
});

test('detail view ignores non-boolean quick actions, disables unavailable target, and backs off on errors', async () => {
  const alarmDevice: Device = {
    ...guards.lock,
    id: 'alarm-enum',
    name: 'Home alarm',
    deviceClass: 'homealarm',
    capabilityOrder: ['homealarm_state'],
    capabilities: {
      homealarm_state: {
        id: 'homealarm_state', baseId: 'homealarm_state', title: 'Alarm', type: 'enum',
        getable: true, setable: true, value: 'disarmed', units: null, min: null, max: null, step: null,
        decimals: null, options: [{ id: 'armed', title: 'Armed' }, { id: 'disarmed', title: 'Disarmed' }],
        titleTrue: null, titleFalse: null, lastUpdated: null,
      },
    },
  };
  const unavailablePlug: Device = { ...plug, id: 'plug-off', name: 'Offline plug', available: false };
  const s = await setup(cameras.mains(), {
    mode: 'served',
    extraDevices: [alarmDevice, unavailablePlug],
    cameraTile: {
      kind: 'camera',
      id: 't-cam',
      deviceId: 'cam-driveway',
      size: 'wide',
      rows: 2,
      quickActions: [
        { kind: 'device', deviceId: alarmDevice.id, capabilityId: 'homealarm_state' },
        { kind: 'device', deviceId: unavailablePlug.id },
      ],
    },
  });
  await s.view()?.updateComplete;
  expect(s.view()!.shadowRoot!.querySelectorAll('mh-hold-button')).toHaveLength(0);
  const offBtn = s.view()!.shadowRoot!.querySelector<HTMLButtonElement>('.quick button.action')!;
  expect(offBtn.disabled).toBe(true);
  s.panel.remove();

  // Backoff on failing mains camera in detail view (does not hammer every 2s).
  const times: number[] = [];
  const start = Date.now();
  const failing = vi.fn(async () => { times.push(Date.now() - start); throw new Error('offline'); });
  const b = await setup(cameras.mains(), { mode: 'blob', fetchBlob: failing });
  await Promise.resolve();
  await Promise.resolve();
  await b.view()?.updateComplete;
  await vi.advanceTimersByTimeAsync(10_000);
  expect(times).toEqual([0, 10_000]);
});

test('fullscreen renders exit button inside stage and exits on revocation', async () => {
  const s = await setup(cameras.mains(), { mode: 'served' });
  await s.view()?.updateComplete;
  const stage = s.view()!.shadowRoot!.querySelector<HTMLElement>('.stage')!;
  stage.requestFullscreen = vi.fn(async () => { throw new Error('blocked'); });
  s.view()!.shadowRoot!.querySelector<HTMLButtonElement>('button.fullscreen')!.click();
  await Promise.resolve();
  await Promise.resolve();
  await s.view()?.updateComplete;
  expect(s.view()!.hasAttribute('fullscreen')).toBe(true);
  expect(stage.querySelector('button.exit-fullscreen')).not.toBeNull();

  await s.setAllowed(false);
  expect(s.view()!.hasAttribute('fullscreen')).toBe(false);
});
