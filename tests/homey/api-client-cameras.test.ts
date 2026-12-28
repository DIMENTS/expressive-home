import { describe, expect, test, vi } from 'vitest';
import { createHomeyApiClient, type ApiClientDeps, type HomeyApiLib } from '../../src/homey/api-client';
import type { ClientEvent } from '../../src/homey/client';
import { MAX_CAMERA_BYTES } from '../../src/controls/camera-image';
import { sampleBytes } from '../helpers/cameras';

const ID = '64a1b2c3d4e5f60718293a4b';
const LOCAL_BASE = 'https://192-168-1-50.homey.homeylocal.com';
const settings = { homeyId: ID, localAddress: '192.168.1.50', apiKey: 'secret-api-key' };

function makeDeps(fetchFn: typeof fetch): ApiClientDeps {
  return {
    fetch: fetchFn,
    setInterval: () => 1,
    clearInterval: () => {},
    addOnlineListener: () => () => {},
    now: () => 1_700_000_000_000,
    setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
  };
}

function makeCameraLib(options: {
  imagesError?: Error;
  noImages?: boolean;
  rawDevices?: Record<string, unknown>;
} = {}) {
  const imageListeners = new Map<string, (raw: unknown) => void>();
  const deviceListeners = new Map<string, (raw: unknown) => void>();
  const rawDevices = options.rawDevices ?? {
    cam1: {
      id: 'cam1',
      name: 'Driveway',
      class: 'camera',
      capabilities: ['alarm_motion'],
      capabilitiesObj: {
        alarm_motion: { id: 'alarm_motion', title: 'Motion', type: 'boolean', getable: true, setable: false, value: false },
      },
      images: [
        {
          id: 'front',
          title: 'Front lens',
          type: 'camera',
          imageObj: {
            id: 'img-obj-1',
            url: '/api/image/img-obj-1',
            ownerUri: 'homey:device:cam1',
            lastUpdated: '2026-12-19T10:00:00.000Z',
          },
        },
        {
          id: 'foreign',
          title: 'Foreign',
          type: 'camera',
          imageObj: {
            id: 'img-obj-2',
            url: 'https://evil.example/steal.jpg',
            ownerUri: 'homey:device:cam1',
            lastUpdated: '2026-12-19T10:00:00.000Z',
          },
        },
      ],
    },
  };

  class HomeyAPIV3Local {
    on() {}
    sessions = { getSessionMe: async () => ({ intersectedScopes: ['homey.device.readonly'] }) };
    devices = {
      getDevices: async () => rawDevices,
      connect: async () => {},
      on: (event: string, fn: (raw: unknown) => void) => { deviceListeners.set(event, fn); },
      setCapabilityValue: async () => {},
    };
    images = options.noImages ? undefined : {
      connect: async () => { if (options.imagesError) throw options.imagesError; },
      on: (event: string, fn: (raw: unknown) => void) => { imageListeners.set(event, fn); },
      getImages: async () => ({
        'img-obj-1': { id: 'img-obj-1', url: '/api/image/img-obj-1', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T10:00:00.000Z' },
      }),
    };
    zones = { getZones: async () => ({}) };
    system = { getInfo: async () => ({}) };
    flow = { getFlows: async () => ({}), getAdvancedFlows: async () => ({}), triggerFlow: async () => {}, triggerAdvancedFlow: async () => {} };
    insights = { getLogs: async () => ({}), getLogEntries: async () => ({ values: [] }) };
    destroy() {}
  }

  return { lib: { HomeyAPIV3Local } as unknown as HomeyApiLib, imageListeners, deviceListeners };
}

function probeOr(handler: (url: string, init?: RequestInit) => Promise<Response>): typeof fetch {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/api/manager/system/ping') || url.endsWith(LOCAL_BASE) || url.endsWith(`${LOCAL_BASE}/`)) {
      return new Response('true', { status: 200, headers: { 'X-Homey-ID': ID } });
    }
    return handler(url, init);
  }) as unknown as typeof fetch;
}

describe('api-client cameras', () => {
  test('keeps raw image URLs private and emits cameraImage on image.update', async () => {
    const { lib, imageListeners } = makeCameraLib();
    const client = createHomeyApiClient(lib, settings, makeDeps(probeOr(async () => new Response(sampleBytes.jpeg))));
    const events: ClientEvent[] = [];
    client.subscribe((event) => events.push(event));

    const snap = await client.connect();
    expect(snap.devices['cam1']?.images).toEqual([
      { id: 'front', title: 'Front lens', type: 'camera', lastUpdated: '2026-12-19T10:00:00.000Z' },
      { id: 'foreign', title: 'Foreign', type: 'camera', lastUpdated: '2026-12-19T10:00:00.000Z' },
    ]);
    expect(JSON.stringify(snap.devices['cam1'])).not.toContain('/api/image/');
    expect(JSON.stringify(snap.devices['cam1'])).not.toContain('ownerUri');
    expect(client.cameraImageUrl?.('cam1', 'front')).toBe('/api/image/img-obj-1');

    imageListeners.get('image.update')?.({
      id: 'img-obj-1',
      url: '/api/image/img-obj-1?rev=2',
      ownerUri: 'homey:device:cam1',
      lastUpdated: '2026-12-19T12:34:56.000Z',
    });

    expect(events).toContainEqual({
      type: 'cameraImage',
      deviceId: 'cam1',
      imageId: 'front',
      lastUpdated: '2026-12-19T12:34:56.000Z',
    });
    expect(client.cameraImageUrl?.('cam1', 'front')).toBe('/api/image/img-obj-1?rev=2');
  });

  test('survives missing or 403 api.images manager without breaking connection', async () => {
    const denied = Object.assign(new Error('forbidden'), { statusCode: 403 });
    const c1 = createHomeyApiClient(makeCameraLib({ imagesError: denied }).lib, settings, makeDeps(probeOr(async () => new Response(''))));
    await expect(c1.connect()).resolves.toMatchObject({ homeyId: ID });

    const c2 = createHomeyApiClient(makeCameraLib({ noImages: true }).lib, settings, makeDeps(probeOr(async () => new Response(''))));
    await expect(c2.connect()).resolves.toMatchObject({ homeyId: ID });
  });

  test('readCameraImage sends bearer auth, redirect manual, validates magic bytes and caps size', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetchFn = probeOr(async (url, init) => {
      calls.push({ url, init });
      return new Response(sampleBytes.png, {
        status: 200,
        headers: { 'content-type': 'image/jpeg', 'content-length': String(sampleBytes.png.length) },
      });
    });
    const client = createHomeyApiClient(makeCameraLib().lib, settings, makeDeps(fetchFn));
    await client.connect();

    const data = await client.readCameraImage!('cam1', 'front');
    expect(data.type).toBe('image/png');
    expect(data.bytes).toEqual(sampleBytes.png);
    expect(calls[0]?.url).toBe(`${LOCAL_BASE}/api/image/img-obj-1`);
    expect(calls[0]?.init?.redirect).toBe('manual');
    const auth = new Headers(calls[0]?.init?.headers).get('authorization');
    expect(auth).toBe('Bearer secret-api-key');
  });

  test('rejects foreign origins, redirects, SVG, oversize payloads and emits authError on 401 without leaking secrets', async () => {
    const { lib } = makeCameraLib();
    const fetchFn = probeOr(async (url) => {
      if (url.includes('redirect')) return new Response('', { status: 302, headers: { location: 'https://evil.example/' } });
      if (url.includes('svg')) return new Response(sampleBytes.svg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      if (url.includes('big')) return new Response(new Uint8Array(16), { status: 200, headers: { 'content-length': String(MAX_CAMERA_BYTES + 10) } });
      if (url.includes('unauth')) return new Response('no', { status: 401 });
      return new Response(sampleBytes.jpeg, { status: 200 });
    });
    const client = createHomeyApiClient(lib, settings, makeDeps(fetchFn));
    const events: ClientEvent[] = [];
    client.subscribe((event) => events.push(event));
    await client.connect();

    await expect(client.readCameraImage!('cam1', 'foreign')).rejects.toThrow('bad-url');

    // swap raw URLs via image.update to exercise redirect, svg, oversize and 401
    const lib2 = makeCameraLib();
    const c2 = createHomeyApiClient(lib2.lib, settings, makeDeps(fetchFn));
    c2.subscribe((event) => events.push(event));
    await c2.connect();

    lib2.imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/redirect', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:00.000Z' });
    await expect(c2.readCameraImage!('cam1', 'front')).rejects.toThrow('redirect-refused');
    await expect(c2.readCameraImage!('cam1', 'front')).rejects.not.toThrow(/secret-api-key|\/api\/image|evil\.example/);

    lib2.imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/svg', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:01.000Z' });
    await expect(c2.readCameraImage!('cam1', 'front')).rejects.toThrow('bad-image');

    lib2.imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/big', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:02.000Z' });
    await expect(c2.readCameraImage!('cam1', 'front')).rejects.toThrow('too-large');

    lib2.imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/unauth', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:03.000Z' });
    await expect(c2.readCameraImage!('cam1', 'front')).rejects.toThrow('auth');
    expect(events).toContainEqual({ type: 'authError' });
  });

  test('classifies opaqueredirect as redirect-refused and caller abort as aborted', async () => {
    const fetchFn = probeOr(async (url, init) => {
      if (url.includes('opaque')) return { type: 'opaqueredirect', status: 0, ok: false, headers: new Headers(), body: null } as unknown as Response;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
      });
    });
    const { lib, imageListeners } = makeCameraLib();
    const client = createHomeyApiClient(lib, settings, makeDeps(fetchFn));
    await client.connect();

    imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/opaque', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:04.000Z' });
    await expect(client.readCameraImage!('cam1', 'front')).rejects.toThrow('redirect-refused');

    imageListeners.get('image.update')?.({ id: 'img-obj-1', url: '/api/image/slow', ownerUri: 'homey:device:cam1', lastUpdated: '2026-12-19T12:00:05.000Z' });
    const ac = new AbortController();
    const pending = client.readCameraImage!('cam1', 'front', { signal: ac.signal });
    ac.abort();
    await expect(pending).rejects.toThrow('aborted');
  });
});
