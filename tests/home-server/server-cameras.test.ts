import { createHash, randomBytes } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { CameraError, type CameraFetchResult, type CameraService } from '../../src/home-server/cameras';
import { createButtons } from '../../src/home-server/buttons';
import { createFlowKey } from '../../src/home-server/flow-key';
import { createHubLink } from '../../src/home-server/hub-link';
import { createNight } from '../../src/home-server/night';
import { createPairing } from '../../src/home-server/pairing';
import { createHomeServer } from '../../src/home-server/server';
import { createSharedLayouts } from '../../src/home-server/shared-layouts';
import { createSharedLooks } from '../../src/home-server/shared-looks';
import { createSharedWidgets } from '../../src/home-server/shared-widgets';
import type { ClientEvent } from '../../src/homey/client';
import { fakeHub, HOMEY_ID } from '../helpers/fake-hub';
import { cameras as camFixtures, sampleBytes } from '../helpers/cameras';

const servers: { close(): Promise<void> }[] = [];
afterEach(async () => {
  for (const s of servers.splice(0)) await s.close();
});

async function setup(customFetch?: CameraService['fetch'], options: { hubSilent?: boolean } = {}) {
  const cam = camFixtures.mains();
  const baseHub = fakeHub({
    homeyId: HOMEY_ID,
    softwareVersion: '13.5.5',
    scopes: ['homey.device.readonly'],
    devices: { [cam.id]: cam },
    zones: {},
    flows: [],
  });
  let emitHub: (event: ClientEvent) => void = () => {};
  const hubClient = {
    ...baseHub,
    subscribe(listener: (event: ClientEvent) => void) {
      emitHub = listener;
      return baseHub.subscribe(listener);
    },
  };
  const hub = createHubLink({
    // a hub that never answers: nothing of it is known yet
    createClient: () => (options.hubSilent ? new Promise<never>(() => {}) : Promise.resolve(hubClient)),
    setTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    now: () => 0,
  });
  const pairing = createPairing({
    load: () => [],
    save: () => {},
    now: () => Date.now(),
    token: () => randomBytes(32).toString('base64url'),
    code: () => '123456',
    fingerprint: (t) => createHash('sha256').update(t).digest('hex'),
  });
  const cameras: CameraService = {
    fetch: vi.fn(customFetch ?? (async (): Promise<CameraFetchResult> => ({
      bytes: sampleBytes.jpeg,
      type: 'image/jpeg',
      updatedAt: '2026-12-19T12:00:00.000Z',
      source: 'fresh',
    }))),
    invalidate: vi.fn(),
    revoke: vi.fn(),
    clear: vi.fn(),
    reset: vi.fn(),
    heldBytes: () => 0,
  };
  const layouts = createSharedLayouts({ load: () => undefined, save: () => {} });
  const looks = createSharedLooks({ load: () => undefined, save: () => {} });
  const widgets = createSharedWidgets({ load: () => undefined, save: () => {} });
  const night = createNight({ load: () => undefined, save: () => {}, now: () => 0 });
  const flowKey = createFlowKey({ load: () => undefined, save: () => {}, request: async () => ({ status: 200, body: {} }) });
  const buttons = createButtons({
    load: () => undefined, save: () => {}, flows: () => [], pressTimeout: 60, now: () => 0,
    setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    card: { getArgumentValues: async () => [], on: () => {}, registerRunListener: () => {}, trigger: async () => undefined },
  });

  const server = createHomeServer({
    pairing, layouts, looks, widgets, night, flowKey, buttons, cameras,
    build: () => 'test',
    hub,
    homeyId: () => HOMEY_ID,
    setInterval: () => 0,
    clearInterval: () => {},
    file: async () => null,
  });
  servers.push(server);
  hub.start();
  await new Promise<void>((r) => setTimeout(r, 20));
  await new Promise<void>((r) => server.server.listen(0, '127.0.0.1', r));
  const port = (server.server.address() as AddressInfo).port;

  const pair = (name: string): { id: string; cookie: string } => {
    const made = pairing.openCode('scan', 'use', true);
    const redeemed = pairing.redeem(made.code, name);
    if (!redeemed.ok) throw new Error('pair failed');
    return { id: redeemed.device.id, cookie: `mh_device=${redeemed.token}` };
  };

  const ask = (path: string, options: { method?: string; cookie?: string; headers?: Record<string, string>; body?: unknown } = {}) =>
    new Promise<{ status: number; headers: Record<string, string | string[] | undefined>; body: Buffer }>((resolve, reject) => {
      const req = httpRequest(
        {
          host: '127.0.0.1',
          port,
          path,
          method: options.method ?? 'GET',
          headers: {
            host: `127.0.0.1:${port}`,
            ...(options.cookie ? { cookie: options.cookie } : {}),
            ...(options.method && options.method !== 'GET' ? { origin: `http://127.0.0.1:${port}` } : {}),
            ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
            ...options.headers,
          },
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks) }));
        },
      );
      req.on('error', reject);
      req.end(options.body === undefined ? undefined : JSON.stringify(options.body));
    });

  const openSse = (cookie: string) => {
    const events: { event: string; data: string }[] = [];
    let reqRef: ReturnType<typeof httpRequest> | null = null;
    const ready = new Promise<void>((resolve, reject) => {
      const req = httpRequest(
        { host: '127.0.0.1', port, path: '/api/events', method: 'GET', headers: { host: `127.0.0.1:${port}`, cookie } },
        (res) => {
          let buf = '';
          res.on('data', (chunk: Buffer) => {
            buf += chunk.toString('utf8');
            const parts = buf.split('\n\n');
            buf = parts.pop() ?? '';
            for (const part of parts) {
              const ev = /^event: (.+)$/m.exec(part)?.[1] ?? '';
              const data = /^data: (.+)$/m.exec(part)?.[1] ?? '';
              if (ev) events.push({ event: ev, data });
              if (ev === 'hello') resolve();
            }
          });
        },
      );
      reqRef = req;
      req.on('error', reject);
      req.end();
    });
    return { ready, events, close: () => reqRef?.destroy() };
  };

  return { server, pairing, cameras, cam, pair, ask, openSse, emitHub: (e: ClientEvent) => emitHub(e) };
}

describe('a camera on a wall tablet', () => {
  test('goes only when the hub has that camera and the tablet may view cameras, with all wall tablets too', async () => {
    const s = await setup();
    const d = s.pair('Kitchen');
    const sse = s.openSse(d.cookie);
    await sse.ready;
    const { stream } = JSON.parse(sse.events.find((one) => one.event === 'hello')!.data) as { stream: string };
    expect((await s.ask('/api/wall', { method: 'POST', cookie: d.cookie, body: { stream, rest: true, visible: true, fully: false, cards: 2 } })).status).toBe(200);
    const door = { do: 'camera', deviceId: s.cam.id, for: 30 } as const;
    await expect(s.server.wall.send(d.id, { ...door, deviceId: 'missing' })).resolves.toEqual({ ok: false, why: 'unknown-camera' });
    await expect(s.server.wall.send('all', { ...door, deviceId: 'missing' })).resolves.toEqual({ ok: false, why: 'unknown-camera' });
    expect(sse.events.filter((one) => one.event === 'wall')).toEqual([]);
    const done = s.server.wall.send(d.id, door);
    await vi.waitFor(() => { expect(sse.events.filter((one) => one.event === 'wall')).toHaveLength(1); });
    const sent = JSON.parse(sse.events.find((one) => one.event === 'wall')!.data) as { id: string };
    expect(sent).toEqual({ id: expect.any(String), ...door });
    expect((await s.ask('/api/wall', { method: 'POST', cookie: d.cookie, body: { ack: sent.id } })).status).toBe(200);
    await expect(done).resolves.toEqual({ ok: true });
    s.pairing.setCameras(d.id, false);
    await expect(s.server.wall.send(d.id, door)).resolves.toEqual({ ok: false, why: 'no-camera-access' });
    await expect(s.server.wall.send('all', door)).resolves.toEqual({ ok: false, why: 'no-camera-access' });
    expect(sse.events.filter((one) => one.event === 'wall')).toHaveLength(1);
    sse.close();
  });

  test('before the hub answered, a camera is said not to have arrived, not to be unknown', async () => {
    const s = await setup(undefined, { hubSilent: true });
    const d = s.pair('Kitchen');
    await expect(s.server.wall.send(d.id, { do: 'camera', deviceId: s.cam.id, for: 30 })).resolves.toEqual({ ok: false, why: 'not-arrived' });
  });
});

describe('server camera route and SSE filtering', () => {
  test('serves validated image headers on happy path and enforces method, fetch-site, path, auth, permission and whitelist', async () => {
    const s = await setup();
    const d = s.pair('Kitchen');
    const path = `/api/camera/${s.cam.id}/img-driveway`;

    expect((await s.ask(path, { method: 'POST', cookie: d.cookie })).status).toBe(405);
    expect((await s.ask(path, { cookie: d.cookie, headers: { 'sec-fetch-site': 'cross-site' } })).status).toBe(403);
    expect((await s.ask('/api/camera/../secret', { cookie: d.cookie })).status).toBe(400);
    expect((await s.ask('/api/camera/a%2fb/c', { cookie: d.cookie })).status).toBe(400);
    expect((await s.ask('/api/camera/only-one', { cookie: d.cookie })).status).toBe(400);
    expect((await s.ask(path)).status).toBe(401);
    expect((await s.ask(`/api/camera/${s.cam.id}/unknown`, { cookie: d.cookie })).status).toBe(404);
    expect((await s.ask('/api/camera/missing/img', { cookie: d.cookie })).status).toBe(404);

    const ok = await s.ask(`${path}?fresh=1&v=99`, { cookie: d.cookie });
    expect(ok.status).toBe(200);
    expect(ok.headers['content-type']).toBe('image/jpeg');
    expect(ok.headers['cache-control']).toBe('no-store, private');
    expect(ok.headers['x-content-type-options']).toBe('nosniff');
    expect(ok.headers['referrer-policy']).toBe('no-referrer');
    expect(ok.headers['x-camera-source']).toBe('fresh');
    expect(ok.headers['x-camera-updated']).toBe('2026-12-19T12:00:00.000Z');
    expect(new Uint8Array(ok.body)).toEqual(sampleBytes.jpeg);

    const session = JSON.parse((await s.ask('/api/session', { cookie: d.cookie })).body.toString('utf8')) as { device: { cameras: boolean } };
    expect(session.device.cameras).toBe(true);

    s.pairing.setCameras(d.id, false);
    expect((await s.ask(path, { cookie: d.cookie })).status).toBe(403);
  });

  test('re-checks camera permission after await so revocation mid-fetch returns 403 with zero bytes', async () => {
    let release!: () => void;
    const s = await setup(async () => {
      await new Promise<void>((resolve) => { release = resolve; });
      return { bytes: sampleBytes.jpeg, type: 'image/jpeg', updatedAt: 'bad\r\nheader', source: 'fresh' };
    });
    const d = s.pair('Hallway');
    const pending = s.ask(`/api/camera/${s.cam.id}/img-driveway`, { cookie: d.cookie });
    await new Promise((r) => setTimeout(r, 15));
    s.pairing.setCameras(d.id, false);
    release();
    const res = await pending;
    expect(res.status).toBe(403);
    expect(res.body.toString('utf8')).toContain('camera-forbidden');
  });

  test('returns 429 camera-budget when battery budget is exhausted', async () => {
    const s = await setup(async () => { throw new CameraError('budget', 429); });
    const d = s.pair('Kitchen');
    const res = await s.ask(`/api/camera/${s.cam.id}/img-driveway?fresh=1`, { cookie: d.cookie });
    expect(res.status).toBe(429);
    expect(res.body.toString('utf8')).toContain('camera-budget');
  });

  test('a device without the right to view cameras gets no name or time of a picture, in the snapshot or live; the right brings them, and taking it away hides them again', async () => {
    const s = await setup();
    const allowed = s.pair('Kitchen');
    const denied = s.pair('Hallway');
    s.pairing.setCameras(denied.id, false);
    const imagesIn = async (cookie: string) =>
      (JSON.parse((await s.ask('/api/snapshot', { cookie })).body.toString('utf8')) as { snapshot: { devices: Record<string, { images?: unknown[] }> } }).snapshot.devices[s.cam.id]!.images;
    const full = [{ id: 'img-driveway', title: 'Driveway', type: 'camera', lastUpdated: '2026-12-19T12:00:00.000Z' }];
    const hidden = [{ id: 'img-driveway', title: '', type: 'camera', lastUpdated: null }];
    expect(await imagesIn(allowed.cookie)).toEqual(full);
    expect(await imagesIn(denied.cookie)).toEqual(hidden);

    const sseA = s.openSse(allowed.cookie);
    const sseD = s.openSse(denied.cookie);
    await Promise.all([sseA.ready, sseD.ready]);
    const lastDevice = (events: { event: string; data: string }[]) =>
      (JSON.parse(events.filter((e) => e.event === 'hub' && e.data.includes('"type":"device"')).at(-1)!.data) as { device: { images?: unknown[] } }).device.images;
    try {
      const later = { ...full[0]!, lastUpdated: '2026-12-19T12:06:00.000Z' };
      s.emitHub({ type: 'device', device: { ...s.cam, images: [later] } });
      await new Promise((r) => setTimeout(r, 20));
      expect(lastDevice(sseA.events)).toEqual([later]);
      expect(lastDevice(sseD.events)).toEqual(hidden);

      s.pairing.setCameras(denied.id, true);
      await new Promise((r) => setTimeout(r, 20));
      expect(lastDevice(sseD.events)).toEqual([later]);
      s.pairing.setCameras(denied.id, false);
      await new Promise((r) => setTimeout(r, 20));
      expect(lastDevice(sseD.events)).toEqual(hidden);
    } finally {
      sseA.close();
      sseD.close();
    }
  });

  test('a new connection with the hub resets the pictures, not the budget of a battery camera', async () => {
    const s = await setup();
    expect(s.cameras.reset).toHaveBeenCalledOnce();
    expect(s.cameras.clear).not.toHaveBeenCalled();
  });

  test('intercepts cameraImage before tell, invalidates cache, filters SSE streams by current access, and pushes access event', async () => {
    const s = await setup();
    const allowed = s.pair('Kitchen');
    const denied = s.pair('Hallway');
    s.pairing.setCameras(denied.id, false);

    const sseA = s.openSse(allowed.cookie);
    const sseD = s.openSse(denied.cookie);
    await Promise.all([sseA.ready, sseD.ready]);

    try {
      expect(JSON.parse(sseA.events.find((e) => e.event === 'hello')!.data).cameras).toBe(true);
      expect(JSON.parse(sseD.events.find((e) => e.event === 'hello')!.data).cameras).toBe(false);

      s.emitHub({ type: 'cameraImage', deviceId: s.cam.id, imageId: 'img-driveway', lastUpdated: '2026-12-19T12:05:00.000Z' });
      await new Promise((r) => setTimeout(r, 20));
      expect(s.cameras.invalidate).toHaveBeenCalledWith(s.cam.id, 'img-driveway');
      expect(sseA.events.some((e) => e.event === 'hub' && e.data.includes('cameraImage'))).toBe(true);
      expect(sseD.events.some((e) => e.event === 'hub' && e.data.includes('cameraImage'))).toBe(false);

      s.pairing.setCameras(allowed.id, false);
      await new Promise((r) => setTimeout(r, 20));
      expect(sseA.events.some((e) => e.event === 'access' && JSON.parse(e.data).cameras === false)).toBe(true);
      expect(s.cameras.revoke).toHaveBeenCalledWith(false);
    } finally {
      sseA.close();
      sseD.close();
    }
  });
});
