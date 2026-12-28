import { EventEmitter } from 'node:events';
import { describe, expect, test, vi } from 'vitest';
import {
  BATTERY_HOURLY_BUDGET,
  CAMERA_CACHE_MAX_BYTES,
  CAMERA_CACHE_TTL_MS,
  CAMERA_COOLDOWN_MS,
  CameraError,
  createCameras,
  isLocalIpAddress,
  type CameraHttpRequest,
  type CameraHttpResponse,
  type CameraRequestFn,
} from '../../src/home-server/cameras';
import { sampleBytes } from '../helpers/cameras';

function fakeResponse(statusCode: number, body: Uint8Array, headers: Record<string, string> = {}): CameraHttpResponse & EventEmitter {
  const emitter = new EventEmitter();
  return Object.assign(emitter, {
    statusCode,
    headers,
    destroy: () => { emitter.removeAllListeners(); },
  }) as unknown as CameraHttpResponse & EventEmitter;
}

function makeHarness(options: {
  localUrl?: string;
  urls?: Record<string, string>;
  handler?: (url: URL, headers: Record<string, string>, respond: (res: CameraHttpResponse & EventEmitter) => void, req: CameraHttpRequest) => void;
  lookupIp?: string;
  /** Timers to run by hand; without it they are real. */
  timers?: { fn: () => void; ms: number; cleared: boolean }[];
} = {}) {
  let time = 1_700_000_000_000;
  let calls = 0;
  const seenHeaders: Record<string, string>[] = [];
  const urls = options.urls ?? {
    'cam1/img1': '/api/image/obj-1',
    'cam1/img2': '/api/image/obj-2',
    'a:b/c': '/api/image/colon-1',
    'a/b:c': '/api/image/colon-2',
  };

  const request: CameraRequestFn = (url, reqOptions, callback) => {
    calls += 1;
    seenHeaders.push(reqOptions.headers);
    const reqEmitter = new EventEmitter();
    const req: CameraHttpRequest = {
      on: (event, listener) => { reqEmitter.on(event, listener); },
      destroy: () => { reqEmitter.emit('error', new Error('destroyed')); },
      end: () => {
        const proceed = () => {
          if (options.handler) {
            options.handler(url, reqOptions.headers, callback, req);
            return;
          }
          const res = fakeResponse(200, sampleBytes.jpeg, { 'content-length': String(sampleBytes.jpeg.length) });
          callback(res);
          queueMicrotask(() => {
            res.emit('data', sampleBytes.jpeg);
            res.emit('end');
          });
        };
        if (options.lookupIp !== undefined) {
          reqOptions.lookup(url.hostname, {}, (err) => {
            if (err) { reqEmitter.emit('error', err); return; }
            proceed();
          });
        } else {
          proceed();
        }
      },
    };
    return req;
  };

  const service = createCameras({
    getLocalUrl: async () => options.localUrl ?? 'https://192.168.1.50',
    getToken: async () => 'owner-secret-token',
    resolveUrl: (d, i) => urls[`${d}/${i}`] ?? null,
    now: () => time,
    setTimeout: (fn, ms) => {
      if (!options.timers) return globalThis.setTimeout(fn, ms);
      const timer = { fn, ms, cleared: false };
      options.timers.push(timer);
      return timer;
    },
    clearTimeout: (handle) => {
      if (options.timers) { (handle as { cleared: boolean }).cleared = true; return; }
      globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
    },
    request,
    lookup: ((_host: string, _opts: unknown, cb: (err: NodeJS.ErrnoException | null, address: string, family: number) => void) => {
      cb(null, options.lookupIp ?? '192.168.1.50', 4);
    }) as never,
    log: vi.fn(),
  });

  return {
    service,
    getCalls: () => calls,
    seenHeaders,
    advance: (ms: number) => { time += ms; },
    setUrl: (d: string, i: string, url: string) => { urls[`${d}/${i}`] = url; },
  };
}

describe('isLocalIpAddress', () => {
  test('accepts loopback and private LAN addresses and rejects public internet addresses', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '172.16.1.2', '192.168.1.50', '169.254.1.2', '::1', '::ffff:192.168.1.50']) {
      expect(isLocalIpAddress(ip), ip).toBe(true);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '172.32.0.1', '192.169.0.1', '2606:4700:4700::1111', '::ffff:8.8.8.8', 'not-an-ip']) {
      expect(isLocalIpAddress(ip), ip).toBe(false);
    }
  });
});

describe('createCameras proxy', () => {
  test('uses collision-free cache keys for IDs containing colons', async () => {
    const h = makeHarness({
      handler: (url, _headers, cb) => {
        const bytes = url.pathname.endsWith('colon-1') ? sampleBytes.jpeg : sampleBytes.png;
        const res = fakeResponse(200, bytes);
        cb(res);
        queueMicrotask(() => { res.emit('data', bytes); res.emit('end'); });
      },
    });
    const r1 = await h.service.fetch('a:b', 'c', { isBattery: false });
    const r2 = await h.service.fetch('a', 'b:c', { isBattery: false });
    expect(r1.type).toBe('image/jpeg');
    expect(r2.type).toBe('image/png');
    expect(h.getCalls()).toBe(2);
  });

  test('coalesces concurrent requests with single-flight and sends bearer token', async () => {
    let release!: () => void;
    const h = makeHarness({
      handler: (_url, _headers, cb) => {
        const res = fakeResponse(200, sampleBytes.jpeg);
        release = () => { res.emit('data', sampleBytes.jpeg); res.emit('end'); };
        cb(res);
      },
    });
    const p1 = h.service.fetch('cam1', 'img1', { isBattery: false });
    const p2 = h.service.fetch('cam1', 'img1', { isBattery: false });
    await Promise.resolve();
    await Promise.resolve();
    release();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(h.getCalls()).toBe(1);
    expect(h.seenHeaders[0]?.['authorization']).toBe('Bearer owner-secret-token');
    expect(r1.type).toBe('image/jpeg');
    expect(r2.bytes).toEqual(sampleBytes.jpeg);
  });

  test('reserves 1 concurrency slot for high-priority requests so 3 normal fetches do not starve detail view', async () => {
    const releases: (() => void)[] = [];
    const started: string[] = [];
    const h = makeHarness({
      urls: {
        'c1/i': '/api/image/1',
        'c2/i': '/api/image/2',
        'c3/i': '/api/image/3',
        'c4/i': '/api/image/4',
        'cd/i': '/api/image/detail',
      },
      handler: (url, _headers, cb) => {
        started.push(url.pathname);
        const res = fakeResponse(200, sampleBytes.jpeg);
        releases.push(() => { res.emit('data', sampleBytes.jpeg); res.emit('end'); });
        cb(res);
      },
    });
    const n1 = h.service.fetch('c1', 'i', { isBattery: false });
    const n2 = h.service.fetch('c2', 'i', { isBattery: false });
    const n3 = h.service.fetch('c3', 'i', { isBattery: false });
    const n4 = h.service.fetch('c4', 'i', { isBattery: false });
    const hi = h.service.fetch('cd', 'i', { isBattery: false, priority: 'high' });

    await new Promise((r) => setTimeout(r, 10));
    expect(started).toContain('/api/image/1');
    expect(started).toContain('/api/image/2');
    expect(started).toContain('/api/image/3');
    expect(started).toContain('/api/image/detail');
    expect(started).not.toContain('/api/image/4');

    while (releases.length > 0) {
      releases.shift()!();
      await new Promise((r) => setTimeout(r, 5));
    }
    await Promise.all([n1, n2, n3, n4, hi]);
    expect(started).toContain('/api/image/4');
  });

  test('enforces fresh cooldown returning cache, TTL expiry, and battery hourly budget per deviceId', async () => {
    const h = makeHarness();
    const first = await h.service.fetch('cam1', 'img1', { isBattery: true, fresh: true });
    expect(first.source).toBe('fresh');
    expect(h.getCalls()).toBe(1);

    // within 5 s cooldown: returns 200 cache without upstream fetch
    h.advance(CAMERA_COOLDOWN_MS - 100);
    const cool = await h.service.fetch('cam1', 'img1', { isBattery: true, fresh: true });
    expect(cool.source).toBe('cache');
    expect(h.getCalls()).toBe(1);

    // TTL expires cache
    h.advance(CAMERA_CACHE_TTL_MS + 1000);
    const afterTtl = await h.service.fetch('cam1', 'img1', { isBattery: true });
    expect(afterTtl.source).toBe('fresh');
    expect(h.getCalls()).toBe(2);

    // consume remaining battery budget across both lenses of cam1
    for (let i = 1; i < BATTERY_HOURLY_BUDGET; i += 1) {
      h.advance(CAMERA_COOLDOWN_MS + 1);
      await h.service.fetch('cam1', i % 2 === 0 ? 'img1' : 'img2', { isBattery: true, fresh: true });
    }
    h.advance(CAMERA_COOLDOWN_MS + 1);
    await expect(h.service.fetch('cam1', 'img1', { isBattery: true, fresh: true })).rejects.toMatchObject<Partial<CameraError>>({
      code: 'budget',
      status: 429,
    });
  });

  test('a camera on mains gets a fresh picture every 2 s when asked, so live in the detail view is live', async () => {
    const h = makeHarness();
    expect((await h.service.fetch('cam1', 'img1', { isBattery: false, fresh: true })).source).toBe('fresh');
    h.advance(1_900);
    expect((await h.service.fetch('cam1', 'img1', { isBattery: false, fresh: true })).source).toBe('cache');
    h.advance(200);
    expect((await h.service.fetch('cam1', 'img1', { isBattery: false, fresh: true })).source).toBe('fresh');
    expect(h.getCalls()).toBe(2);
  });

  test('the live cooldown of a camera on mains counts per picture; a battery camera rests as a whole', async () => {
    const mains = makeHarness();
    await mains.service.fetch('cam1', 'img2', { isBattery: false });
    expect((await mains.service.fetch('cam1', 'img1', { isBattery: false, fresh: true })).source).toBe('fresh');
    mains.advance(500);
    expect((await mains.service.fetch('cam1', 'img2', { isBattery: false, fresh: true })).source).toBe('fresh');
    expect((await mains.service.fetch('cam1', 'img1', { isBattery: false, fresh: true })).source).toBe('cache');
    expect(mains.getCalls()).toBe(3);

    const battery = makeHarness();
    await battery.service.fetch('cam1', 'img2', { isBattery: true });
    expect((await battery.service.fetch('cam1', 'img1', { isBattery: true, fresh: true })).source).toBe('fresh');
    battery.advance(500);
    expect((await battery.service.fetch('cam1', 'img2', { isBattery: true, fresh: true })).source).toBe('cache');
    expect(battery.getCalls()).toBe(2);
  });

  test('a picture nobody asks for again leaves memory once it is too old', async () => {
    const timers: { fn: () => void; ms: number; cleared: boolean }[] = [];
    const h = makeHarness({ timers });
    const runDue = (): void => {
      for (const timer of timers.splice(0)) if (!timer.cleared && timer.ms > 1_000) timer.fn();
    };
    await h.service.fetch('cam1', 'img1', { isBattery: false });
    h.advance(30_000);
    await h.service.fetch('cam1', 'img2', { isBattery: false });
    expect(h.service.heldBytes()).toBe(2 * sampleBytes.jpeg.length);

    // the first is too old, the second not yet
    h.advance(CAMERA_CACHE_TTL_MS - 30_000 + 1);
    runDue();
    expect(h.service.heldBytes()).toBe(sampleBytes.jpeg.length);
    h.advance(30_000);
    runDue();
    expect(h.service.heldBytes()).toBe(0);
    // with nothing held, nothing is waiting
    expect(timers.filter((timer) => !timer.cleared && timer.ms > 1_000)).toEqual([]);
  });

  test('a new connection with the hub forgets the pictures, but a battery camera keeps its rest and its hourly budget', async () => {
    const h = makeHarness();
    for (let i = 0; i < BATTERY_HOURLY_BUDGET; i += 1) {
      await h.service.fetch('cam1', 'img1', { isBattery: true, fresh: true });
      h.advance(CAMERA_COOLDOWN_MS + 1);
    }
    expect(h.service.heldBytes()).toBeGreaterThan(0);
    h.service.reset();
    expect(h.service.heldBytes()).toBe(0);
    await expect(h.service.fetch('cam1', 'img1', { isBattery: true, fresh: true })).rejects.toMatchObject<Partial<CameraError>>({ code: 'budget' });
    // a camera on mains is asked again at once
    expect((await h.service.fetch('cam1', 'img2', { isBattery: false, fresh: true })).source).toBe('fresh');
  });

  test('evicts oldest entries when global 16 MiB LRU cache cap is exceeded', async () => {
    const largeJpeg = new Uint8Array(3 * 1024 * 1024);
    largeJpeg.set(sampleBytes.jpeg, 0);
    expect(CAMERA_CACHE_MAX_BYTES).toBe(16 * 1024 * 1024);
    const urls = Object.fromEntries(['c1', 'c2', 'c3', 'c4', 'c5', 'c6'].map((id) => [`${id}/i`, `/${id}`]));
    const h = makeHarness({
      urls,
      handler: (_url, _headers, cb) => {
        const res = fakeResponse(200, largeJpeg);
        cb(res);
        queueMicrotask(() => { res.emit('data', largeJpeg); res.emit('end'); });
      },
    });
    for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
      await h.service.fetch(id, 'i', { isBattery: false });
    }
    expect(h.getCalls()).toBe(6);

    // c1 must have been evicted by 16 MiB LRU cap
    await h.service.fetch('c1', 'i', { isBattery: false });
    expect(h.getCalls()).toBe(7);
    // c6 should still be cached
    const c6 = await h.service.fetch('c6', 'i', { isBattery: false });
    expect(c6.source).toBe('cache');
    expect(h.getCalls()).toBe(7);
  });

  test('invalidate prevents an in-flight stale fetch from repopulating the cache', async () => {
    let release!: () => void;
    let calls = 0;
    const h = makeHarness({
      handler: (_url, _headers, cb) => {
        calls += 1;
        const payload = calls === 1 ? sampleBytes.jpeg : sampleBytes.png;
        const res = fakeResponse(200, payload);
        if (calls === 1) {
          release = () => { res.emit('data', payload); res.emit('end'); };
          cb(res);
        } else {
          cb(res);
          queueMicrotask(() => { res.emit('data', payload); res.emit('end'); });
        }
      },
    });
    const stalePromise = h.service.fetch('cam1', 'img1', { isBattery: false });
    await new Promise((r) => setTimeout(r, 10));
    h.service.invalidate('cam1', 'img1');
    release();
    await stalePromise;

    const fresh = await h.service.fetch('cam1', 'img1', { isBattery: false });
    expect(fresh.source).toBe('fresh');
    expect(fresh.type).toBe('image/png');
    expect(calls).toBe(2);
  });

  test('blocks SSRF, DNS rebinding, redirects, bad MIME and oversize payloads', async () => {
    const foreign = makeHarness({ urls: { 'cam1/img1': 'https://evil.example/a.jpg' } });
    await expect(foreign.service.fetch('cam1', 'img1', { isBattery: false })).rejects.toMatchObject({ code: 'not-allowed' });

    const rebind = makeHarness({ localUrl: 'https://my-homey.local', lookupIp: '8.8.8.8' });
    await expect(rebind.service.fetch('cam1', 'img1', { isBattery: false })).rejects.toMatchObject({ code: 'not-allowed' });

    const redirect = makeHarness({
      handler: (_url, _headers, cb) => cb(fakeResponse(302, new Uint8Array(0), { location: 'https://evil.example/' })),
    });
    await expect(redirect.service.fetch('cam1', 'img1', { isBattery: false })).rejects.toMatchObject({ code: 'not-allowed' });

    const svg = makeHarness({
      handler: (_url, _headers, cb) => {
        const res = fakeResponse(200, sampleBytes.svg, { 'content-type': 'image/jpeg' });
        cb(res);
        queueMicrotask(() => { res.emit('data', sampleBytes.svg); res.emit('end'); });
      },
    });
    await expect(svg.service.fetch('cam1', 'img1', { isBattery: false })).rejects.toMatchObject({ code: 'bad-image' });

    const bigHeader = makeHarness({
      handler: (_url, _headers, cb) => cb(fakeResponse(200, sampleBytes.jpeg, { 'content-length': String(5 * 1024 * 1024) })),
    });
    await expect(bigHeader.service.fetch('cam1', 'img1', { isBattery: false })).rejects.toMatchObject({ code: 'too-large' });
  });

  test('revoke bumps generation so in-flight fetch is never cached and clears buffers when nobody has access', async () => {
    let release!: () => void;
    const h = makeHarness({
      handler: (_url, _headers, cb) => {
        const res = fakeResponse(200, sampleBytes.jpeg);
        release = () => { res.emit('data', sampleBytes.jpeg); res.emit('end'); };
        cb(res);
      },
    });
    const pending = h.service.fetch('cam1', 'img1', { isBattery: false });
    await Promise.resolve();
    await Promise.resolve();
    h.service.revoke(false);
    release();
    await pending;

    // cache must still be empty after in-flight fetch finished post-revoke
    const next = h.service.fetch('cam1', 'img1', { isBattery: false });
    await Promise.resolve();
    await Promise.resolve();
    release();
    await next;
    expect(h.getCalls()).toBe(2);
  });
});
