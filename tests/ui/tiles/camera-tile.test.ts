// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { CameraImageData } from '../../../src/controls/camera-image';
import type { TileSpec } from '../../../src/dashboard/types';
import type { Device } from '../../../src/homey/types';
import { NOTHING_FREE, type FreePlaces } from '../../../src/theme/css/free-places';
import { sanitizeCss } from '../../../src/theme/css/sanitize';
import { shapeRoom } from '../../../src/theme/shapes';
import type { BoxContext, CameraAccess, DashboardStatus, StyleContext, UiContext } from '../../../src/ui/app/context';
import { CAMERA_INTERVAL_MS } from '../../../src/ui/model/camera-view';
import { PLAIN_BOX } from '../../../src/ui/own-css';
import type { MhIcon } from '../../../src/ui/parts/icon';
import '../../../src/ui/tiles/index';
import { MhCameraTile } from '../../../src/ui/tiles/camera-tile';
import { createTile, tileSizes } from '../../../src/ui/tiles/registry';
import type { TileElement } from '../../../src/ui/tiles/tile-base';
import { cameras, sampleBytes, sampleImage } from '../../helpers/cameras';
import { inside } from '../../helpers/mount';
import { structure } from '../../helpers/structure';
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
  /** Whether the pictures stand still; left out, the app knows no standing still. */
  still?: boolean;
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
  const stillListeners = new Set<{ hear: () => void }>();
  let still = opts.still ?? false;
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
    ...(opts.still === undefined ? {} : { still: () => still, onStill: (hear: () => void) => { const one = { hear }; stillListeners.add(one); return () => { stillListeners.delete(one); }; } }),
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
  const setStill = async (next: boolean) => {
    still = next;
    for (const { hear } of stillListeners) hear();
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
    setStill,
    stillListeners,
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

test.each([['served', 'interval'], ['blob', 'interval'], ['served', 'passive'], ['blob', 'passive']] as const)('a camera that left the page asks for nothing more, and shows a picture at once when it is back (%s, %s)', async (mode, refreshMode) => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:test');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.mains(), { mode, spec: { refreshMode } });
  /** How many pictures came in so much time, each as soon as it was asked for; they load off the page as well. */
  const pictures = async (ms: number): Promise<number> => {
    let came = 0;
    for (let at = 0; at <= ms; at += CAMERA_INTERVAL_MS) {
      await vi.advanceTimersByTimeAsync(at === 0 ? 0 : CAMERA_INTERVAL_MS);
      await s.tile.updateComplete;
      const pending = s.shadow().querySelector<HTMLImageElement>('img.pending');
      if (pending) { came += 1; await s.loadImg(pending); }
    }
    return came;
  };
  const again = refreshMode === 'interval' ? 3 : 0;
  expect(await pictures(3 * CAMERA_INTERVAL_MS)).toBe(1 + again);
  s.tile.remove();
  const asked = s.fetchBlob.mock.calls.length;
  expect(await pictures(5 * CAMERA_INTERVAL_MS)).toBe(0);
  // drawn once more while it is away
  s.tile.requestUpdate();
  expect(await pictures(5 * CAMERA_INTERVAL_MS)).toBe(0);
  expect(s.fetchBlob).toHaveBeenCalledTimes(asked);
  document.body.append(s.tile);
  // only once it is in view
  expect(await pictures(CAMERA_INTERVAL_MS)).toBe(0);
  FakeIntersectionObserver.instances.at(-1)!.trigger(true, s.tile);
  expect(await pictures(0)).toBe(1);
  expect(s.shadow().querySelector('img.shown')).not.toBeNull();
  expect(await pictures(3 * CAMERA_INTERVAL_MS)).toBe(again);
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
  expect(s.shadow().querySelector<MhIcon>('.badge.tamper mh-icon')?.set).toBe('material');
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

test('while the pictures stand still nothing is fetched and nothing says so; after that it goes on by itself', async () => {
  for (const mode of ['blob', 'served'] as const) {
    const s = await setup(cameras.mains(), { mode, still: true });
    const asked = () => (mode === 'blob' ? s.fetchBlob.mock.calls.length : s.shadow().querySelectorAll('img').length);
    await vi.advanceTimersByTimeAsync(60_000);
    expect([mode, asked()]).toEqual([mode, 0]);
    expect(s.text()).not.toContain('Gepauzeerd');
    await s.setStill(false);
    await vi.waitFor(() => expect(asked()).toBe(1));
    s.tile.remove();
  }
});

test('a camera that already shows a picture keeps it while standing still, and asks for the next one after that', async () => {
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:still');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.mains(), { mode: 'blob', still: false });
  await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(1));
  await s.tile.updateComplete;
  await s.loadImg();
  const badges = () => [...s.shadow().querySelectorAll('.badge')].map((badge) => badge.textContent?.trim());
  const before = badges();
  await s.setStill(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect([s.fetchBlob.mock.calls.length, s.shadow().querySelector('img.shown') !== null, badges()]).toEqual([1, true, before]);
  s.store.apply({ type: 'cameraImage', deviceId: 'cam-driveway', imageId: 'img-driveway', lastUpdated: '2026-12-19T12:01:30.000Z' });
  s.flush();
  await s.setStill(false);
  // in its own rhythm, not once more for every pop-up
  await vi.advanceTimersByTimeAsync(9_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(2);
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-driveway', expect.any(String), expect.objectContaining({ fresh: true }));
});

test('a camera that stood still after an error tries again as soon as that ends', async () => {
  const fetchBlob = vi.fn(async (): Promise<CameraImageData> => { throw new Error('network'); });
  const s = await setup(cameras.mains(), { mode: 'blob', still: false, fetchBlob });
  await vi.waitFor(() => expect(s.text()).toContain('Opnieuw proberen'));
  await s.setStill(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(fetchBlob).toHaveBeenCalledTimes(1);
  await s.setStill(false);
  await vi.waitFor(() => expect(fetchBlob).toHaveBeenCalledTimes(2));
  await vi.advanceTimersByTimeAsync(10_000);
  expect(fetchBlob).toHaveBeenCalledTimes(3);
});

test('a battery camera with a new picture from while it stood still shows it after that, and is not asked twice for the same one', async () => {
  const renewed = (at: string) => ({ type: 'cameraImage', deviceId: 'cam-garden', imageId: 'img-garden', lastUpdated: at }) as const;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:battery');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  const s = await setup(cameras.battery(), { mode: 'blob', still: false });
  const fetched = async (times: number) => {
    await vi.waitFor(() => expect(s.fetchBlob).toHaveBeenCalledTimes(times));
    await vi.waitFor(() => expect(s.shadow().querySelector('img.pending')).not.toBeNull());
    await s.loadImg(s.shadow().querySelector<HTMLImageElement>('img.pending'));
  };
  await fetched(1);
  // one that came just before, still being waited out
  s.store.apply(renewed('2026-12-19T12:01:30.000Z'));
  s.flush();
  await s.tile.updateComplete;
  await s.setStill(true);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(1);
  await s.setStill(false);
  await fetched(2);
  expect(s.fetchBlob).toHaveBeenLastCalledWith('cam-garden', 'img-garden', expect.objectContaining({ fresh: false }));
  await s.setStill(true);
  s.store.apply(renewed('2026-12-19T12:02:30.000Z'));
  s.flush();
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(2);
  await s.setStill(false);
  await fetched(3);
  await s.setStill(true);
  await s.setStill(false);
  await vi.advanceTimersByTimeAsync(60_000);
  expect(s.fetchBlob).toHaveBeenCalledTimes(3);
});

test('a camera that is gone no longer hears about standing still, and one that comes back hears it once', async () => {
  const s = await setup(cameras.mains(), { mode: 'blob', still: false });
  expect(s.stillListeners.size).toBe(1);
  s.tile.remove();
  expect(s.stillListeners.size).toBe(0);
  document.body.append(s.tile);
  await s.tile.updateComplete;
  expect(s.stillListeners.size).toBe(1);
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

// ----- an inside that own CSS draws -----

const freeing = (tile: FreePlaces['tile'], extra: Partial<BoxContext> = {}): BoxContext => ({ ...PLAIN_BOX, version: 2, cssKey: 'text', house: true, free: { ...NOTHING_FREE, tile }, ...extra });
const parts = (element: Element): string[] => (element.getAttribute('part') ?? '').split(' ').filter(Boolean);
const isFree = (tile: Element): boolean => tile.shadowRoot!.querySelector('.inside') !== null;
const wear = async (tile: TileElement, change: Partial<UiContext>): Promise<void> => {
  tile.ctx = { ...tile.ctx, ...change };
  for (let i = 0; i < 3; i += 1) await tile.updateComplete;
};
/** The same one while something moves before it. */
const moving = (device: Device): Device => ({ ...device, capabilities: { ...device.capabilities, alarm_motion: { ...device.capabilities['alarm_motion']!, value: true } } });
/** A camera whose inside own CSS draws. */
async function framed(device: Device, opts: SetupOptions = {}, box = freeing(['camera'])) {
  const made = await setup(device, opts);
  await wear(made.tile, { box });
  return made;
}

test('own CSS for the inside of a camera frees it, by a part of its own or by one of every tile; what it could do before does not', () => {
  const free = (css: string) => sanitizeCss(css, { list: 'wide', keyframes: 'k', version: 2 }).free.tile;
  for (const css of ['tile-inside kind-camera) { grid-template-rows: minmax(0, 1fr) auto; }', 'tile-backdrop kind-camera) { background: #123456; }', 'camera-frame) { margin: 10px; }', 'camera-frame kind-camera) { margin: 10px; }']) {
    expect([css, free(`::part(${css}`)]).toEqual([css, ['camera']]);
  }
  expect([free('::part(tile-inside) { grid-template-rows: minmax(0, 1fr) auto; }'), free('::part(tile-backdrop) { background: #123456; }')]).toEqual(['all', 'all']);
  expect(free('::part(camera) { background: #123456; } ::part(camera-badge) { color: #ffffff; } ::part(camera-meta) { padding: 4px; } ::part(tile-name) { color: #ffffff; } ::part(tile) { padding: 4px; }')).toEqual([]);
});

test('a camera is drawn freely where own CSS draws its kind, and every other one is what it always was', async () => {
  const s = await setup(cameras.mains());
  await s.loadImg();
  const plain = structure(s.tile);
  for (const [box, free] of [[freeing(['light']), false], [freeing(['camera']), true], [freeing('all'), true], [freeing([]), false]] as const) {
    await wear(s.tile, { box });
    expect([box.free.tile, isFree(s.tile)]).toEqual([box.free.tile, free]);
    if (!free) expect(structure(s.tile)).toBe(plain);
  }
});

test('a shape of the theme alone frees no camera, and one that own CSS draws is not cut to it: that would take pieces off its picture', async () => {
  const style: StyleContext = { iconFiles: {}, shape: { name: 'cookie-12', room: shapeRoom('cookie-12'), mask: null }, ownLetters: false };
  const s = await setup(cameras.mains());
  await s.loadImg();
  const plain = structure(s.tile);
  for (const version of [0, 1]) {
    await wear(s.tile, { style, box: freeing('all', { version }) });
    expect([isFree(s.tile), structure(s.tile)]).toEqual([false, plain]);
  }
  await wear(s.tile, { box: freeing(['camera']) });
  expect([isFree(s.tile), s.shadow().querySelector('.shaped, .masked'), Array.from({ length: s.tile.style.length }, (_, at) => s.tile.style.item(at)).filter((name) => name.startsWith('--_'))]).toEqual([true, null, []]);
});

test('a free camera: what own CSS draws lies under all of it, and nothing around the picture or on it has a name', async () => {
  for (const density of ['comfortable', 'compact', 'phone'] as const) {
    const s = await framed(moving(cameras.battery()), { density });
    await s.loadImg();
    const box = inside(s.tile, '.tile');
    expect([...box.children].map((own) => own.classList[own.classList.length - 1])).toEqual(['inside', 'touch', 'keep', 'refresh', 'hit', 'layer']);
    const wide = density === 'phone' ? [] : ['wide'];
    expect(parts(box)).toEqual(['tile', 'camera', 'on', ...wide, 'kind-camera']);
    const [own, keep] = [inside(s.tile, '.inside'), inside(s.tile, '.keep')];
    expect([own, keep].map((element) => element.getAttribute('aria-hidden'))).toEqual(['true', 'true']);
    const named = [own, ...own.querySelectorAll('[part]')].map(parts);
    expect(named.map(([name]) => name)).toEqual(['tile-inside', 'tile-backdrop', 'camera-frame', 'tile-head', 'tile-icon', 'tile-text', 'tile-name', 'tile-state']);
    for (const [name, ...rest] of named) expect([name, rest]).toEqual([name, ['on', ...wide, 'free', 'kind-camera']]);
    expect(own.querySelector('.name')!.textContent).toBe('Garden');
    expect(own.querySelector('.state')!.textContent).toBe(s.shadow().querySelector('.meta .sub')!.textContent);
    // only the tile itself has a name besides: no rule comes to the picture, or to what lies on it
    expect([...s.shadow().querySelectorAll('[part]')].filter((element) => element !== box && !own.contains(element))).toEqual([]);
    expect([own.querySelector('img'), keep.querySelector('img'), s.shadow().querySelectorAll('.touch > .frame > img.shown').length]).toEqual([null, null, 1]);
    document.body.replaceChildren();
  }
});

test('what is touched of a free camera is what it was, by the same names, and opens and refreshes the same', async () => {
  const s = await setup(cameras.mains());
  await s.loadImg();
  const touched = (): (string | null)[] => [...s.shadow().querySelectorAll('button, [tabindex]')].filter((own) => !own.closest('[inert]')).map((own) => own.getAttribute('aria-label'));
  const plain = touched();
  const face = inside(s.tile, '.face');
  face.focus();
  await wear(s.tile, { box: freeing(['camera']) });
  expect([touched(), inside(s.tile, '.face') === face, s.shadow().activeElement === face]).toEqual([plain, true, true]);
  face.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  expect(s.actions.openDevice).toHaveBeenCalledWith('cam-driveway', 'cam-tile-1');
  inside(s.tile, '.refresh').click();
  await s.tile.updateComplete;
  expect(s.shadow().querySelector('img.pending')!.getAttribute('src')).toContain('fresh=1');
  const css = MhCameraTile.styles.map(String).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.camera\.free > :is\(\.more, \.grip, \.refresh, \.retry\) \{[^}]*z-index: var\(--layer-box-controls\)/);
});

test('what the dashboard has to say of a camera it says itself, over whatever own CSS draws, with the signs it has for it', async () => {
  const seen = (s: { tile: TileElement }): string[] => {
    const layer = inside(s.tile, '.layer:last-child');
    expect(layer.closest('.tile')!.querySelector('.inside')!.textContent).not.toMatch(/Vergrendeld en|Gepauzeerd|Beweging|geen beeld/);
    return [...layer.querySelectorAll('mh-icon')].map((icon) => `${icon.getAttribute('name')} ${icon.parentElement!.textContent!.trim()}`.trim());
  };
  const says = async (device: Device, opts: SetupOptions, load = true): Promise<string[][]> => {
    const s = await setup(device, opts);
    if (load) await s.loadImg();
    const plain = [...s.shadow().querySelectorAll('.badge > mh-icon, .placeholder > mh-icon')].map((icon) => `${icon.getAttribute('name')} ${icon.parentElement!.textContent!.trim()}`.trim());
    await wear(s.tile, { box: freeing(['camera']) });
    const own = seen(s);
    expect([...s.shadow().querySelectorAll('.badge, .placeholder, .notice')].filter((element) => !element.closest('.layer:last-child'))).toEqual([]);
    s.tile.remove();
    return [[...own].sort(), [...plain].sort()];
  };
  for (const [device, opts, load, sign] of [
    [cameras.mains(), { allowed: false }, false, 'lock'], [cameras.mains(), { paused: true }, true, 'pause'], [moving(cameras.mains()), {}, true, 'sensors'], [cameras.battery(), {}, true, 'battery_full'],
    [cameras.mains({ images: [] }), {}, false, 'videocam_off'], [cameras.mains(), { status: { route: null } }, false, 'videocam_off'],
  ] as const) {
    const [own, plain] = await says(device, opts, load);
    expect(own!.some((text) => text.startsWith(`${sign} `)), sign).toBe(true);
    expect(own, sign).toEqual(plain);
  }
});

test('a free camera without a picture can be tried again, and has its line around it while something moves', async () => {
  const s = await framed(cameras.mains());
  await s.errorImg();
  expect([s.shadow().querySelector('.retry')!.textContent, inside(s.tile, '.layer:last-child .placeholder').textContent!.trim()]).toEqual(['Opnieuw proberen', 'Camera niet bereikbaar']);
  inside(s.tile, '.retry').click();
  await s.tile.updateComplete;
  expect(s.shadow().querySelector('img.pending')).not.toBeNull();
  const css = MhCameraTile.styles.map(String).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.camera\.free\.motion > \.layer \{[^}]*outline: var\(--camera-outline-width\) solid var\(--camera-motion-outline\)/);
});

test('somebody who tampers with a camera is an alarm: then it is the plain one, of which nothing has a name', async () => {
  const s = await framed(cameras.mains());
  await s.loadImg();
  expect(isFree(s.tile)).toBe(true);
  const say = async (value: boolean): Promise<void> => {
    s.store.apply({ type: 'capability', deviceId: 'cam-driveway', capabilityId: 'alarm_tamper', value, at: null });
    s.flush();
    for (let i = 0; i < 3; i += 1) await s.tile.updateComplete;
  };
  await say(true);
  expect([isFree(s.tile), s.tile.state, s.shadow().querySelector('[part]'), inside(s.tile, '.tile').matches('.tamper.nameless'), s.shadow().querySelector('.badge.tamper')!.textContent!.trim()]).toEqual([false, 'danger', null, true, 'Sabotage']);
  await say(false);
  expect(isFree(s.tile)).toBe(true);
  // where own CSS draws no camera it keeps its names
  await wear(s.tile, { box: freeing([]) });
  await say(true);
  expect([parts(inside(s.tile, '.tile')).slice(0, 3), s.shadow().querySelector('.nameless')]).toEqual([['tile', 'camera', 'alert'], null]);
});

test('somebody who tampers with a camera and then pulls its plug is still an alarm, which no own CSS comes to', async () => {
  const mains = cameras.mains();
  const gone = (value: boolean): Device => ({
    ...mains, available: false, capabilityOrder: [...mains.capabilityOrder, 'alarm_tamper'],
    capabilities: { ...mains.capabilities, alarm_tamper: { ...mains.capabilities['alarm_motion']!, id: 'alarm_tamper', baseId: 'alarm_tamper', title: 'Tamper', value } },
  });
  const s = await framed(gone(true));
  await s.loadImg();
  expect([isFree(s.tile), s.tile.state, s.shadow().querySelectorAll('[part]').length, inside(s.tile, '.tile').matches('.tamper.nameless'), inside(s.tile, '.badge.tamper').textContent!.trim()]).toEqual([false, 'unavailable', 0, true, 'Sabotage']);
  // without an alarm one that does not answer is drawn as any other, and where own CSS draws no camera nothing changes
  expect(isFree((await framed(gone(false))).tile)).toBe(true);
  await wear(s.tile, { box: freeing([]) });
  expect(parts(inside(s.tile, '.tile')).slice(0, 3)).toEqual(['tile', 'camera', 'unavailable']);
});

test('a camera that becomes free, or plain again, keeps its picture: the same element, and none is asked for', async () => {
  for (const mode of ['served', 'blob'] as const) {
    const s = await setup(cameras.mains(), { mode });
    if (mode === 'blob') await vi.waitFor(() => expect(s.shadow().querySelector('img')).not.toBeNull());
    await s.loadImg();
    const image = s.shadow().querySelector('img.shown')!;
    const address = image.getAttribute('src');
    const asked = s.fetchBlob.mock.calls.length;
    for (const box of [freeing(['camera']), freeing([]), freeing('all', { fell: new Set(['text comfortable camera 2x2']) }), freeing('all')]) {
      await wear(s.tile, { box });
      const now = s.shadow().querySelector('img.shown')!;
      expect([now === image, now.getAttribute('src') === address, s.shadow().querySelectorAll('img').length, s.fetchBlob.mock.calls.length]).toEqual([true, true, 1, asked]);
    }
    expect(isFree(s.tile)).toBe(true);
    document.body.replaceChildren();
  }
});

/** Where these are in a tile of 300 by 200, and what watches them tells of them at once. */
function laidOut(places: Record<string, [left: number, top: number, width: number, height: number]>, style: Record<string, Record<string, string>> = {}): { again(): void } {
  const watchers = new Set<() => void>();
  vi.stubGlobal('ResizeObserver', class { constructor(readonly tell: () => void) { watchers.add(() => tell()); } observe(): void {} unobserve(): void {} disconnect(): void {} });
  for (const wide of ['offsetWidth', 'clientWidth'] as const) vi.spyOn(HTMLElement.prototype, wide, 'get').mockReturnValue(300);
  for (const high of ['offsetHeight', 'clientHeight'] as const) vi.spyOn(HTMLElement.prototype, high, 'get').mockReturnValue(200);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const own = Object.entries(places).find(([which]) => this.matches(which) && (which.startsWith('.tile') || this.closest('.inside, .refresh, .more') !== null));
    const [left, top, width, height] = own ? own[1] : [0, 0, 300, 200];
    for (const [which, all] of Object.entries(style)) if (this.matches(which)) for (const [name, value] of Object.entries(all)) (this as HTMLElement).style.setProperty(name, value, 'important');
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
  return { again: () => { for (const tell of [...watchers]) tell(); } };
}
const roomOf = (tile: Element): string[] => ['top', 'right', 'bottom', 'left'].map((side) => inside(tile, '.tile').style.getPropertyValue(`--_${side}`));
const BUTTONS = { '.refresh': [244, 144, 48, 48], '.more': [260, 4, 36, 36] } as const;

test('the picture stands in the frame of own CSS, less what that is thick, and never further from the edge than so much', async () => {
  const placed = async (frame: [number, number, number, number], css: Record<string, string> = {}, high = 200): Promise<unknown[]> => {
    const { again } = laidOut({ '.tile': [0, 0, 300, high], '.around': frame, '.name': [12, 100, 100, 18], '.state': [12, 120, 60, 16], ...(BUTTONS as unknown as Record<string, [number, number, number, number]>) }, { '.around': css });
    const s = await framed(cameras.mains());
    await s.loadImg();
    again();
    const found = [roomOf(s.tile), s.tile.hasAttribute('captioned')];
    s.tile.remove();
    vi.restoreAllMocks();
    return found;
  };
  expect(await placed([0, 0, 300, 200])).toEqual([['0px', '0px', '0px', '0px'], false]);
  expect(await placed([10, 12, 280, 180])).toEqual([['12px', '10px', '8px', '10px'], false]);
  expect(await placed([0, 0, 300, 200], { padding: '6px', 'border-left-width': '4px', 'border-left-style': 'solid' })).toEqual([['6px', '6px', '6px', '10px'], false]);
  expect(await placed([80, 80, 100, 40])).toEqual([['24px', '24px', '24px', '24px'], false]);
  // a tile is not always as high as a whole number: a line around the picture is seen on every side
  expect(await placed([6, 6, 288, 161.4], {}, 200.4)).toEqual([['6px', '6px', '24px', '6px'], false]);
  expect(await placed([6, 6, 288, 188.4], {}, 200.4)).toEqual([['6px', '6px', '6px', '6px'], false]);
  // one that own CSS leaves away keeps nothing free
  expect(await placed([0, 0, 0, 0])).toEqual([['0px', '0px', '0px', '0px'], false]);
});

test('in a lower frame the picture is smaller and not cut off, with the size it turns out to have; one that is asked to be whole always is that by itself', async () => {
  const lower = { '.tile': [0, 0, 300, 200], '.around': [0, 24, 300, 152] } as unknown as Parameters<typeof laidOut>[0];
  const beside = (tile: Element): string[] => ['beside', 'over'].map((side) => inside(tile, '.tile').style.getPropertyValue(`--_${side}`));
  const { again } = laidOut(lower);
  const s = await framed(cameras.mains());
  await s.loadImg();
  again();
  // of what is not known yet: as the tile
  expect([roomOf(s.tile), beside(s.tile)]).toEqual([['24px', '0px', '24px', '0px'], ['36px', '0px']]);
  const shown = s.shadow().querySelector<HTMLImageElement>('img.shown')!;
  vi.spyOn(shown, 'naturalWidth', 'get').mockReturnValue(1600);
  vi.spyOn(shown, 'naturalHeight', 'get').mockReturnValue(900);
  shown.dispatchEvent(new Event('load'));
  // 1600 by 900: that is 270.22 wide where it is 152 high
  expect(beside(s.tile)).toEqual(['14.89px', '0px']);
  await wear(s.tile, { box: freeing([]) });
  expect(beside(s.tile)).toEqual(['', '']);
  s.tile.remove();
  const whole = await framed(cameras.mains(), { spec: { fit: 'contain' } });
  await whole.loadImg();
  again();
  expect([roomOf(whole.tile), beside(whole.tile)]).toEqual([['24px', '0px', '24px', '0px'], ['0px', '0px']]);
  const css = MhCameraTile.styles.map(String).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/\.free \.frame > img\.layer \{ inset: var\(--_over, 0px\) var\(--_beside, 0px\); width: calc\(100% - 2 \* var\(--_beside, 0px\)\); height: calc\(100% - 2 \* var\(--_over, 0px\)\); \}/);
});

test('its name and time stand beside the picture where own CSS puts them clear of it, and else on it, as on every camera', async () => {
  const buttons = BUTTONS as unknown as Record<string, [number, number, number, number]>;
  const placed = async (frame: [number, number, number, number], name: [number, number, number, number], state: [number, number, number, number], css: Record<string, string> = {}): Promise<unknown[]> => {
    const { again } = laidOut({ '.around': frame, '.name': name, '.state': state, ...buttons }, { '.state': css });
    const s = await framed(cameras.mains());
    await s.loadImg();
    again();
    const found = [s.tile.hasAttribute('captioned'), roomOf(s.tile)[0], roomOf(s.tile)[2]];
    s.tile.remove();
    vi.restoreAllMocks();
    return found;
  };
  expect(await placed([8, 8, 284, 138], [12, 154, 200, 18], [12, 174, 80, 16])).toEqual([true, '8px', '54px']);
  expect(await placed([8, 50, 284, 142], [12, 10, 200, 18], [12, 30, 80, 16])).toEqual([true, '50px', '8px']);
  expect(await placed([0, 0, 300, 200], [12, 154, 200, 18], [12, 174, 80, 16])).toEqual([false, '0px', '0px']);
  // one of them over the picture, out of the tile, or not there to be seen
  expect(await placed([8, 8, 284, 138], [12, 154, 200, 18], [12, 100, 80, 16])).toEqual([false, '8px', '24px']);
  expect(await placed([8, 8, 284, 138], [12, 154, 200, 18], [12, 190, 80, 16])).toEqual([false, '8px', '24px']);
  expect(await placed([8, 8, 284, 138], [12, 154, 200, 18], [0, 0, 0, 0])).toEqual([false, '8px', '24px']);
  expect(await placed([8, 8, 284, 138], [12, 154, 200, 18], [12, 174, 80, 16], { visibility: 'hidden' })).toEqual([false, '8px', '24px']);
  // so low that its buttons would lie over each other
  expect(await placed([8, 8, 284, 90], [12, 104, 200, 38], [12, 144, 80, 46])).toEqual([false, '8px', '24px']);
});

test('the name is there once for the eye, and nobody has to read it through what own CSS does to it', () => {
  const css = MhCameraTile.styles.map(String).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
  expect(css).toMatch(/:host\(\[captioned\]\) \.tile\.camera\.free \.frame > :is\(\.scrim, \.meta\) \{ display: none; \}/);
  expect(css).toMatch(/:host\(:not\(\[captioned\]\)\) \.tile\.camera\.free > \.inside > \.head \{ clip-path: inset\(50%\) !important; \}/);
});

test('its name beside the picture is told of when it cannot be read there, and the camera is the plain one then', async () => {
  const frames: FrameRequestCallback[] = [];
  const run = (): void => { for (const own of frames.splice(0)) own(0); };
  const found = async (name: Record<string, string>, top = 154): Promise<unknown[]> => {
    const { again } = laidOut({ '.around': [8, 8, 284, 138], '.name': [12, top, 200, 18], '.state': [12, top + 20, 80, 16], ...(BUTTONS as unknown as Record<string, [number, number, number, number]>) }, { '.inside .name, .inside .state': name });
    vi.stubGlobal('requestAnimationFrame', (own: FrameRequestCallback) => frames.push(own));
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const report = vi.fn();
    const s = await framed(cameras.mains(), {}, freeing(['camera'], { report, house: false }));
    await s.loadImg();
    again();
    run();
    s.tile.remove();
    vi.restoreAllMocks();
    return report.mock.calls.map(([key, kind, was]) => [key, kind, was]).slice(-1);
  };
  const key = 'text comfortable camera 2x2';
  expect(await found({ color: 'rgb(0, 0, 0)', 'background-color': 'rgb(240, 240, 240)' })).toEqual([[key, 'camera', 'ok']]);
  expect(await found({ color: 'rgb(10, 10, 10)', 'background-color': 'rgb(12, 12, 12)' })).toEqual([[key, 'camera', 'unreadable']]);
  // where it stands on the picture own CSS has no say in it
  expect(await found({ color: 'rgb(10, 10, 10)', 'background-color': 'rgb(12, 12, 12)' }, 60)).toEqual([[key, 'camera', 'ok']]);
  const s = await framed(cameras.mains(), {}, freeing(['camera'], { fell: new Set([key]) }));
  expect(isFree(s.tile)).toBe(false);
});

test('the picture, its signs and its name on it keep the values of the theme, whatever own CSS makes of them around it', async () => {
  document.documentElement.style.setProperty('--camera-badge-bg', '#123456');
  try {
    const s = await framed(cameras.mains());
    const kept = (): string[] => ['.face', '.layer:last-child'].map((which) => s.shadow().querySelector<HTMLElement>(which)?.style.getPropertyValue('--camera-badge-bg') ?? '');
    expect(kept()).toEqual(['#123456', '#123456']);
    document.documentElement.style.setProperty('--camera-badge-bg', '#654321');
    await vi.waitFor(() => expect(kept()).toEqual(['#654321', '#654321']));
    await wear(s.tile, { box: freeing([]) });
    expect([inside(s.tile, '.face').getAttribute('style') ?? '', inside(s.tile, '.tile').getAttribute('style') ?? '']).toEqual(['', '']);
  } finally {
    document.documentElement.removeAttribute('style');
  }
});

test('while it is arranged a free camera opens its menu, and one that is hidden now is the plain one', async () => {
  const s = await framed(cameras.mains(), { editing: true });
  expect([isFree(s.tile), inside(s.tile, '.face').getAttribute('aria-label'), s.shadow().querySelectorAll('.grip').length, s.shadow().querySelector('.refresh')]).toEqual([true, 'Driveway, menu openen', 1, null]);
  await wear(s.tile, { smart: Object.assign(Object.create(s.ctx.smart!) as NonNullable<UiContext['smart']>, { tile: () => ({ hidden: true, level: null, levels: {} }) }) });
  expect([s.tile.concealed, isFree(s.tile)]).toEqual([true, false]);
});
