// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CameraImageData } from '../../../src/controls/camera-image';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import type { CameraAccess, DashboardStatus } from '../../../src/ui/app/context';
import '../../../src/ui/tiles/index';
import { createTile, tileSizes } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cameras, sampleBytes, sampleImage } from '../../helpers/cameras';
import { fakeContext } from '../../helpers/ui-context';

class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  readonly callback: IntersectionObserverCallback;
  readonly observed = new Set<Element>();
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeIntersectionObserver.instances.push(this);
  }
  observe(target: Element): void { this.observed.add(target); }
  unobserve(target: Element): void { this.observed.delete(target); }
  disconnect(): void { this.observed.clear(); }
  trigger(isIntersecting: boolean, target: Element): void {
    this.callback([{ isIntersecting, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-19T12:00:30.000Z'));
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type CameraSpec = Extract<TileSpec, { kind: 'camera' }>;

interface SetupOptions {
  mode?: 'served' | 'blob';
  allowed?: boolean;
  paused?: boolean;
  status?: Partial<DashboardStatus>;
  spec?: Partial<CameraSpec>;
  density?: 'comfortable' | 'compact' | 'phone';
  panel?: boolean;
  editing?: boolean;
  intersecting?: boolean;
  fetchBlob?: CameraAccess['fetchBlob'];
}

async function setup(device: Device, opts: SetupOptions = {}) {
  const listeners = new Set<(allowed: boolean) => void>();
  let allowed = opts.allowed ?? true;
  let paused = opts.paused ?? false;
  const fetchBlob = opts.fetchBlob ?? vi.fn(async (): Promise<CameraImageData> => ({
    bytes: sampleBytes.jpeg,
    type: 'image/jpeg',
    updatedAt: '2026-12-19T12:00:00.000Z',
    source: 'fresh',
  }));
  const camera: CameraAccess = {
    mode: opts.mode ?? 'served',
    allowed: () => allowed,
    onAllowed: (fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    paused: () => paused,
    ...(opts.mode === 'blob' || opts.fetchBlob ? { fetchBlob } : {}),
  };
  const fake = fakeContext([structuredClone(device)], opts.status);
  fake.ctx.camera = camera;
  const spec: CameraSpec = {
    kind: 'camera',
    id: 'cam-tile-1',
    deviceId: device.id,
    size: 'wide',
    rows: 2,
    ...opts.spec,
  };
  const tile = createTile(spec, fake.ctx, opts.density ?? 'comfortable') as TileElement;
  if (opts.panel) tile.panel = true;
  if (opts.editing) tile.editing = true;
  document.body.append(tile);
  await tile.updateComplete;
  const observer = FakeIntersectionObserver.instances.at(-1);
  if (observer && opts.intersecting !== false) {
    observer.trigger(true, tile);
    await tile.updateComplete;
  }
  const setAllowed = async (next: boolean) => {
    allowed = next;
    for (const fn of listeners) fn(next);
    await tile.updateComplete;
  };
  const setPaused = async (next: boolean) => {
    paused = next;
    tile.requestUpdate();
    await tile.updateComplete;
  };
  const loadImg = async (img?: HTMLImageElement | null) => {
    const target = img ?? tile.shadowRoot!.querySelector<HTMLImageElement>('img.pending, img');
    target?.dispatchEvent(new Event('load'));
    await tile.updateComplete;
  };
  const errorImg = async (img?: HTMLImageElement | null) => {
    const target = img ?? tile.shadowRoot!.querySelector<HTMLImageElement>('img.pending, img');
    target?.dispatchEvent(new Event('error'));
    await tile.updateComplete;
  };
  return {
    ...fake,
    tile,
    spec,
    observer,
    fetchBlob: fetchBlob as ReturnType<typeof vi.fn>,
    setAllowed,
    setPaused,
    loadImg,
    errorImg,
    shadow: () => tile.shadowRoot!,
    text: () => tile.shadowRoot!.textContent?.replace(/\s+/g, ' ').trim() ?? '',
  };
}

test('camera tile is registered with wide and single sizes and preserves rows on phone', async () => {
  expect(tileSizes('camera')).toEqual(['wide', 'single']);
  const s = await setup(cameras.mains(), { density: 'phone' });
  expect(s.tile.getAttribute('data-rows')).toBe('2');
});

test('served mode uses two-layer same-origin img src without calling createObjectURL', async () => {
  const createSpy = vi.spyOn(URL, 'createObjectURL');
  const s = await setup(cameras.mains(), { mode: 'served' });
  const pending = s.shadow().querySelector<HTMLImageElement>('img.layer');
  expect(pending).not.toBeNull();
  expect(pending!.getAttribute('src')).toMatch(/^api\/camera\/cam-driveway\/img-driveway\?/);
  expect(pending!.getAttribute('src')).not.toContain('blob:');
  expect(createSpy).not.toHaveBeenCalled();

  await s.loadImg(pending);
  const shown = s.shadow().querySelector<HTMLImageElement>('img.shown');
  expect(shown).not.toBeNull();
  expect(shown!.getAttribute('src')).toContain('api/camera/cam-driveway/img-driveway');
  expect(s.shadow().querySelector('[part~="camera"]')).not.toBeNull();
  expect(s.shadow().querySelector('[part~="camera-meta"]')).not.toBeNull();
  expect(s.shadow().querySelector('.frame')?.getAttribute('aria-live')).toBe('off');
});

test('blob mode fetches image and revokes object URLs on swap, revocation, and disconnect', async () => {
  let seq = 0;
  const createSpy = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:test-${++seq}`);
  const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.mains(), { mode: 'blob', spec: { refreshMode: 'interval' } });
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(1));
  await s.tile.updateComplete;
  expect(createSpy).toHaveBeenCalledTimes(1);
  expect(s.shadow().querySelector<HTMLImageElement>('img.layer')?.getAttribute('src')).toBe('blob:test-1');
  await s.loadImg();

  // Next interval swaps frame and revokes the previous blob URL; a camera on mains asks for a fresh picture each time.
  await vi.advanceTimersByTimeAsync(10_000);
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(2));
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-driveway', 'img-driveway', expect.objectContaining({ fresh: true }));
  await s.tile.updateComplete;
  await s.loadImg(s.shadow().querySelector<HTMLImageElement>('img.pending'));
  expect(revokeSpy).toHaveBeenCalledWith('blob:test-1');

  // Revocation immediately clears image and revokes current blob URL.
  await s.setAllowed(false);
  expect(revokeSpy).toHaveBeenCalledWith('blob:test-2');
  expect(s.shadow().querySelector('img')).toBeNull();
  expect(s.text()).toContain('Geen cameratoegang');

  // Re-allow, load again, then disconnect to verify unmount cleanup.
  await s.setAllowed(true);
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(3));
  await s.tile.updateComplete;
  s.tile.remove();
  expect(revokeSpy).toHaveBeenCalledWith('blob:test-3');
});

test('privacy-locked state makes zero requests and displays locked notice', async () => {
  const s = await setup(cameras.mains(), { mode: 'blob', allowed: false });
  await vi.advanceTimersByTimeAsync(30_000);
  expect(s.fetchBlob).not.toHaveBeenCalled();
  expect(s.shadow().querySelector('img')).toBeNull();
  expect(s.text()).toContain('Geen cameratoegang');
  expect(s.shadow().querySelector('[part~="camera-badge"]')).not.toBeNull();
});

test('motion and tamper states render badges with icon and text', async () => {
  const s = await setup(cameras.floodlight());
  expect(s.tile.state).toBe('on');
  expect(s.shadow().querySelector('[part~="camera-badge"]')?.textContent).toContain('Beweging');
  expect(s.shadow().querySelector('[part~="camera-badge"] mh-icon')).not.toBeNull();

  const flood = cameras.floodlight();
  s.store.apply({
    type: 'device',
    device: {
      ...flood,
      capabilityOrder: [...flood.capabilityOrder, 'alarm_tamper'],
      capabilities: {
        ...flood.capabilities,
        alarm_tamper: {
          id: 'alarm_tamper', baseId: 'alarm_tamper', title: 'Tamper', type: 'boolean',
          getable: true, setable: false, value: true, units: null, min: null, max: null, step: null,
          decimals: null, options: [], titleTrue: null, titleFalse: null, lastUpdated: null,
        },
      },
    },
  });
  s.flush();
  await s.tile.updateComplete;
  expect(s.shadow().querySelector('[part~="camera-badge"]')?.textContent).toContain('Sabotage');
});

test('battery saver camera renders badge and battery %, fetches passively without fresh=1, and debounces updates', async () => {
  const s = await setup(cameras.battery(), { mode: 'blob' });
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(1));
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: false }));
  expect(s.text()).toContain('Batterijspaarstand');
  expect(s.text()).toContain('74%');

  // Even after 60s, passive mode must not poll automatically.
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);

  // Rapid cameraImage updates are debounced for 5 seconds and still omit fresh=1.
  s.store.apply({ type: 'cameraImage', deviceId: 'cam-garden', imageId: 'img-garden', lastUpdated: '2026-12-19T12:01:30.000Z' });
  s.flush();
  await vi.advanceTimersByTimeAsync(2_000);
  s.store.apply({ type: 'cameraImage', deviceId: 'cam-garden', imageId: 'img-garden', lastUpdated: '2026-12-19T12:01:32.000Z' });
  s.flush();
  await vi.advanceTimersByTimeAsync(2_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(3_100);
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(2));
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: false }));
});

test('a battery camera set to refresh on an interval is shown the latest picture but never woken by it', async () => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:battery');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.battery(), { mode: 'blob', spec: { refreshMode: 'interval' } });
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(1));
  await s.tile.updateComplete;
  await s.loadImg();

  await vi.advanceTimersByTimeAsync(10_000);
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(2));
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: false }));
});

test('manual refresh sends fresh=1 with a 5 second cooldown', async () => {
  const s = await setup(cameras.battery(), { mode: 'blob' });
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(1));
  await s.tile.updateComplete;
  const refresh = s.shadow().querySelector<HTMLButtonElement>('button.refresh');
  expect(refresh).not.toBeNull();
  refresh!.click();
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(2));
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: true }));

  // Immediate second click is ignored during cooldown.
  refresh!.click();
  await vi.advanceTimersByTimeAsync(1_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(2);

  await vi.advanceTimersByTimeAsync(4_100);
  refresh!.click();
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(3));
});

test('manual mode never auto-fetches', async () => {
  const s = await setup(cameras.mains(), { mode: 'blob', spec: { refreshMode: 'manual' } });
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.fetchBlob).not.toHaveBeenCalled();
});

test('does not fetch when offscreen, hidden, paused, offline, or editing', async () => {
  const offscreen = await setup(cameras.mains(), { mode: 'blob', intersecting: false });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(offscreen.fetchBlob).not.toHaveBeenCalled();

  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  const hidden = await setup(cameras.mains(), { mode: 'blob' });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(hidden.fetchBlob).not.toHaveBeenCalled();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });

  const paused = await setup(cameras.mains(), { mode: 'blob', paused: true });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(paused.fetchBlob).not.toHaveBeenCalled();

  const offline = await setup(cameras.mains(), { mode: 'blob', status: { route: null } });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(offline.fetchBlob).not.toHaveBeenCalled();

  const editing = await setup(cameras.mains(), { mode: 'blob', editing: true });
  await vi.advanceTimersByTimeAsync(20_000);
  expect(editing.fetchBlob).not.toHaveBeenCalled();
});

test('error backoff escalates 10s, 30s, 60s, 120s and shows retry button', async () => {
  const times: number[] = [];
  const start = Date.now();
  const fetchBlob = vi.fn(async () => { times.push(Date.now() - start); throw new Error('network'); });
  const s = await setup(cameras.mains(), { mode: 'blob', fetchBlob });
  await Promise.resolve();
  await Promise.resolve();
  await s.tile.updateComplete;
  expect(s.text()).toContain('Opnieuw proberen');
  expect(s.shadow().querySelector('mh-icon[name="videocam_off"]')).not.toBeNull();
  expect(s.shadow().querySelector('button.retry')).not.toBeNull();
  expect(s.shadow().querySelector('.face button.retry')).toBeNull();

  await vi.advanceTimersByTimeAsync(220_000);
  expect(times).toEqual([0, 10_000, 40_000, 100_000, 220_000]);
});

test('429 camera-budget keeps last known image and shows budget notice', async () => {
  let call = 0;
  const fetchBlob = vi.fn(async (): Promise<CameraImageData> => {
    call += 1;
    if (call === 1) return { bytes: sampleBytes.jpeg, type: 'image/jpeg', updatedAt: '2026-12-19T12:00:00.000Z', source: 'fresh' };
    throw Object.assign(new Error('camera-budget'), { statusCode: 429, code: 'camera-budget' });
  });
  const s = await setup(cameras.battery(), { mode: 'blob', fetchBlob });
  await vi.waitFor(() => expect(fetchBlob).toHaveBeenCalledTimes(1));
  await s.tile.updateComplete;
  await s.loadImg();
  const refresh = s.shadow().querySelector<HTMLButtonElement>('button.refresh')!;
  refresh.click();
  await vi.waitFor(() => expect(fetchBlob).toHaveBeenCalledTimes(2));
  await Promise.resolve();
  await Promise.resolve();
  await s.tile.updateComplete;
  expect(s.shadow().querySelector('img.shown')).not.toBeNull();
  expect(s.text()).toContain('Uurlimiet bereikt');
});

test('no-image camera shows empty state with videocam_off and opens device panel with tileId on Enter', async () => {
  const noImg = cameras.mains({ images: [] });
  const s = await setup(noImg, { mode: 'served' });
  expect(s.text()).toContain('Nog geen beeld');
  expect(s.shadow().querySelector('mh-icon[name="videocam_off"]')).not.toBeNull();

  const face = s.shadow().querySelector<HTMLElement>('.face')!;
  face.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(s.actions.openDevice).toHaveBeenCalledWith(noImg.id, 'cam-tile-1');
});

test('uses spec.imageId when configured and falls back cleanly if removed', async () => {
  const dual = cameras.doorbellDual();
  const s = await setup(dual, { mode: 'served', spec: { imageId: 'img-package' } });
  expect(s.shadow().querySelector<HTMLImageElement>('img.layer')?.getAttribute('src')).toContain('/img-package?');

  s.store.apply({
    type: 'device',
    device: cameras.doorbellDual({ images: [sampleImage({ id: 'img-front', title: 'Front door' })] }),
  });
  s.flush();
  await s.tile.updateComplete;
  await s.tile.updateComplete;
  expect(s.shadow().querySelector<HTMLImageElement>('img.layer')?.getAttribute('src')).toContain('/img-front?');
});
