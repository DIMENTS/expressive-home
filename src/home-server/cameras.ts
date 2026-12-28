import { lookup as dnsLookup } from 'node:dns';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, isIPv4, isIPv6, type LookupFunction } from 'node:net';
import { MAX_CAMERA_BYTES, detectImageMime, parseCameraTimestamp, resolveSafeCameraUrl, type CameraMime, type CameraSource } from '../controls/camera-image';
import { withoutSecrets } from './hub-link';

export const CAMERA_CACHE_TTL_MS = 60_000;
export const CAMERA_CACHE_MAX_BYTES = 16 * 1024 * 1024;
export const CAMERA_TIMEOUT_MS = 8_000;
export const CAMERA_COOLDOWN_MS = 5_000;
/** The cooldown for a camera on mains: as short as the live refresh of the detail view. */
export const CAMERA_LIVE_COOLDOWN_MS = 2_000;
export const BATTERY_HOURLY_BUDGET = 120;
export const CAMERA_MAX_CONCURRENT = 4;
const BATTERY_WINDOW_MS = 60 * 60_000;
const NOT_LOCAL = 'CAMERA_NOT_LOCAL';

export type CameraErrorCode = 'not-found' | 'not-allowed' | 'bad-image' | 'too-large' | 'timeout' | 'budget' | 'unreachable';

export class CameraError extends Error {
  constructor(readonly code: CameraErrorCode, readonly status: number) {
    super(code);
    this.name = 'CameraError';
  }
}

export interface CameraHttpResponse {
  statusCode?: number;
  headers: Record<string, string | string[] | undefined>;
  on(event: 'data', listener: (chunk: Uint8Array | string) => void): unknown;
  on(event: 'end' | 'aborted', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  destroy(): unknown;
}

export interface CameraHttpRequest {
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}

export interface CameraRequestOptions {
  method: 'GET';
  headers: Record<string, string>;
  lookup: LookupFunction;
  agent: false;
}

export type CameraRequestFn = (url: URL, options: CameraRequestOptions, callback: (response: CameraHttpResponse) => void) => CameraHttpRequest;

export interface CameraFetchResult {
  bytes: Uint8Array;
  type: CameraMime;
  updatedAt: string | null;
  source: CameraSource;
}

export interface CameraFetchOptions {
  fresh?: boolean;
  priority?: 'normal' | 'high';
  isBattery: boolean;
  updatedAt?: string | null;
}

export interface CamerasDeps {
  getLocalUrl(): Promise<string>;
  getToken(): Promise<string>;
  resolveUrl(deviceId: string, imageId: string): string | null;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  request?: CameraRequestFn;
  lookup?: LookupFunction;
  timeoutMs?: number;
  log?(message: string): void;
}

const isPrivateIPv4 = (address: string): boolean => {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a = 0, b = 0] = parts;
  return (
    a === 127
    || a === 10
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 169 && b === 254)
  );
};

/** Accepts only loopback and private LAN addresses so DNS rebinding cannot reach the public internet. */
export function isLocalIpAddress(address: string): boolean {
  const plain = address.replace(/%.*$/, '');
  if (isIPv4(plain)) return isPrivateIPv4(plain);
  if (!isIPv6(plain)) return false;
  const lower = plain.toLowerCase();
  if (lower === '::1' || lower === '0:0:0:0:0:0:0:1') return true;
  if (lower.startsWith('::ffff:')) return isPrivateIPv4(lower.slice(7));
  // unique local fc00::/7 or link-local fe80::/10
  return /^f[cd][0-9a-f]{2}:/i.test(lower) || /^fe[89ab][0-9a-f]:/i.test(lower);
}

const defaultLookup: LookupFunction = (hostname, options, callback) => dnsLookup(hostname, options, callback);

const guardedLocalLookup = (lookup: LookupFunction): LookupFunction => (hostname, options, callback) => {
  const reply = callback as (error: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void;
  lookup(hostname, options, (error, address, family) => {
    if (error) { reply(error, ''); return; }
    const addresses = Array.isArray(address) ? address.map((entry) => entry.address) : [address];
    if (addresses.length === 0 || addresses.some((one) => !isLocalIpAddress(one))) {
      reply(Object.assign(new Error('not-local'), { code: NOT_LOCAL }), '');
      return;
    }
    reply(null, address, family);
  });
};

const defaultRequest: CameraRequestFn = (url, options, callback) =>
  (url.protocol === 'https:' ? httpsRequest : httpRequest)(url, options, callback) as CameraHttpRequest;

const headerValue = (response: CameraHttpResponse, name: string): string | null => {
  const raw = response.headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value : null;
};

interface CacheEntry {
  bytes: Uint8Array;
  type: CameraMime;
  updatedAt: string | null;
  storedAt: number;
}

interface Waiter {
  priority: 'normal' | 'high';
  run(): void;
}

/**
 * In-memory still image proxy for Homey cameras.
 * Enforces single-flight coalescing, priority concurrency slots, LRU memory limits,
 * cooldowns (per device on a battery, per picture on mains), battery hourly budgets, SSRF/DNS-rebinding guards and revocation safety.
 */
export function createCameras(deps: CamerasDeps) {
  const cache = new Map<string, CacheEntry>();
  let cacheBytes = 0;
  const inflight = new Map<string, { gen: number; promise: Promise<CameraFetchResult> }>();
  const keyGens = new Map<string, number>();
  const keyGenOf = (key: string): number => keyGens.get(key) ?? 0;
  /** When a fresh picture was last asked: by device for a battery camera, which wakes as a whole, by picture on mains. */
  const cooldownAt = new Map<string, number>();
  const batteryHits = new Map<string, number[]>();
  let generation = 0;

  let activeNormal = 0;
  let activeHigh = 0;
  const queue: Waiter[] = [];

  const keyOf = (deviceId: string, imageId: string): string => JSON.stringify([deviceId, imageId]);
  const cooldownKeyOf = (deviceId: string, imageId: string, isBattery: boolean): string =>
    (isBattery ? JSON.stringify([deviceId]) : keyOf(deviceId, imageId));

  const removeCacheKey = (key: string): void => {
    const entry = cache.get(key);
    if (!entry) return;
    cacheBytes -= entry.bytes.byteLength;
    cache.delete(key);
  };

  const getCached = (key: string, now: number): CacheEntry | null => {
    const entry = cache.get(key);
    if (!entry) return null;
    if (now - entry.storedAt > CAMERA_CACHE_TTL_MS) {
      removeCacheKey(key);
      return null;
    }
    // touch for LRU ordering
    cache.delete(key);
    cache.set(key, entry);
    return entry;
  };

  /** A picture that is too old leaves memory by itself, also when nobody asks for it again. */
  let sweepTimer: unknown = null;
  const stopSweep = (): void => {
    if (sweepTimer !== null) deps.clearTimeout(sweepTimer);
    sweepTimer = null;
  };
  const scheduleSweep = (): void => {
    if (sweepTimer !== null || cache.size === 0) return;
    let oldest = Infinity;
    for (const entry of cache.values()) oldest = Math.min(oldest, entry.storedAt);
    sweepTimer = deps.setTimeout(sweep, Math.max(0, oldest + CAMERA_CACHE_TTL_MS + 1 - deps.now()));
  };
  function sweep(): void {
    sweepTimer = null;
    const now = deps.now();
    for (const [key, entry] of [...cache]) if (now - entry.storedAt > CAMERA_CACHE_TTL_MS) removeCacheKey(key);
    scheduleSweep();
  }

  const putCache = (key: string, entry: CacheEntry): void => {
    if (entry.bytes.byteLength > CAMERA_CACHE_MAX_BYTES) return;
    removeCacheKey(key);
    while (cacheBytes + entry.bytes.byteLength > CAMERA_CACHE_MAX_BYTES && cache.size > 0) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      removeCacheKey(oldest);
    }
    cache.set(key, entry);
    cacheBytes += entry.bytes.byteLength;
    scheduleSweep();
  };

  const pruneBudget = (deviceId: string, now: number): number[] => {
    const hits = (batteryHits.get(deviceId) ?? []).filter((ts) => now - ts < BATTERY_WINDOW_MS);
    if (hits.length === 0) batteryHits.delete(deviceId);
    else batteryHits.set(deviceId, hits);
    return hits;
  };

  const canStart = (priority: 'normal' | 'high'): boolean => {
    const total = activeNormal + activeHigh;
    if (total >= CAMERA_MAX_CONCURRENT) return false;
    // Reserve 1 slot exclusively for high-priority requests (detail view / alerts).
    if (priority === 'normal' && activeNormal >= CAMERA_MAX_CONCURRENT - 1) return false;
    return true;
  };

  const pump = (): void => {
    const highIndex = queue.findIndex((item) => item.priority === 'high');
    if (highIndex !== -1 && canStart('high')) {
      const [next] = queue.splice(highIndex, 1);
      activeHigh += 1;
      next!.run();
      pump();
      return;
    }
    const normalIndex = queue.findIndex((item) => item.priority === 'normal');
    if (normalIndex !== -1 && canStart('normal')) {
      const [next] = queue.splice(normalIndex, 1);
      activeNormal += 1;
      next!.run();
      pump();
    }
  };

  const withSlot = <T>(priority: 'normal' | 'high', task: () => Promise<T>): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const run = (): void => {
        task().then(resolve, reject).finally(() => {
          if (priority === 'high') activeHigh -= 1;
          else activeNormal -= 1;
          pump();
        });
      };
      if (canStart(priority)) {
        if (priority === 'high') activeHigh += 1;
        else activeNormal += 1;
        run();
      } else {
        queue.push({ priority, run });
      }
    });

  const requestFn = deps.request ?? defaultRequest;
  const lookupFn = guardedLocalLookup(deps.lookup ?? defaultLookup);
  const timeoutMs = deps.timeoutMs ?? CAMERA_TIMEOUT_MS;

  const fetchUpstream = (url: URL, token: string): Promise<{ bytes: Uint8Array; type: CameraMime }> =>
    new Promise((resolve, reject) => {
      const literal = url.hostname.replace(/^\[(.*)\]$/, '$1');
      if (isIP(literal) !== 0 && !isLocalIpAddress(literal)) {
        reject(new CameraError('not-allowed', 403));
        return;
      }

      let done = false;
      let req: CameraHttpRequest | null = null;
      let res: CameraHttpResponse | null = null;

      const finish = (err: CameraError | null, result?: { bytes: Uint8Array; type: CameraMime }): void => {
        if (done) return;
        done = true;
        deps.clearTimeout(timer);
        res?.destroy();
        if (err) {
          req?.destroy();
          reject(err);
        } else {
          resolve(result!);
        }
      };

      const timer = deps.setTimeout(() => finish(new CameraError('timeout', 504)), timeoutMs);

      try {
        req = requestFn(
          url,
          {
            method: 'GET',
            headers: { authorization: `Bearer ${token}`, accept: 'image/jpeg, image/png, image/webp' },
            lookup: lookupFn,
            agent: false,
          },
          (response) => {
            if (done) { response.destroy(); return; }
            res = response;
            const status = response.statusCode ?? 0;
            if (status >= 300 && status < 400) { finish(new CameraError('not-allowed', 403)); return; }
            if (status === 404 || status === 410) { finish(new CameraError('not-found', 404)); return; }
            if (status !== 200) { finish(new CameraError('unreachable', 502)); return; }

            const declared = Number(headerValue(response, 'content-length') ?? 0);
            if (Number.isFinite(declared) && declared > MAX_CAMERA_BYTES) {
              finish(new CameraError('too-large', 502));
              return;
            }

            const chunks: Uint8Array[] = [];
            let size = 0;
            response.on('data', (chunk) => {
              const part = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
              size += part.length;
              if (size > MAX_CAMERA_BYTES) {
                finish(new CameraError('too-large', 502));
                return;
              }
              chunks.push(part);
            });
            response.on('error', () => finish(new CameraError('unreachable', 502)));
            response.on('aborted', () => finish(new CameraError('unreachable', 502)));
            response.on('end', () => {
              const bytes = new Uint8Array(Buffer.concat(chunks));
              const type = detectImageMime(bytes);
              if (!type) { finish(new CameraError('bad-image', 502)); return; }
              finish(null, { bytes, type });
            });
          },
        );
        req.on('error', (error) => {
          const code = (error as NodeJS.ErrnoException).code;
          finish(new CameraError(code === NOT_LOCAL ? 'not-allowed' : 'unreachable', code === NOT_LOCAL ? 403 : 502));
        });
        req.end();
      } catch (error) {
        deps.log?.(`Camera fetch error: ${withoutSecrets(error)}`);
        finish(new CameraError('unreachable', 502));
      }
    });

  return {
    async fetch(deviceId: string, imageId: string, options: CameraFetchOptions): Promise<CameraFetchResult> {
      const now = deps.now();
      const key = keyOf(deviceId, imageId);
      const cached = getCached(key, now);

      if (!options.fresh && cached) {
        return { bytes: cached.bytes, type: cached.type, updatedAt: cached.updatedAt, source: 'cache' };
      }

      if (options.fresh && cached) {
        const lastFresh = cooldownAt.get(cooldownKeyOf(deviceId, imageId, options.isBattery));
        const cooldown = options.isBattery ? CAMERA_COOLDOWN_MS : CAMERA_LIVE_COOLDOWN_MS;
        if (lastFresh !== undefined && now - lastFresh < cooldown) {
          return { bytes: cached.bytes, type: cached.type, updatedAt: cached.updatedAt, source: 'cache' };
        }
      }

      const startKeyGen = keyGenOf(key);
      const running = inflight.get(key);
      if (running && running.gen === startKeyGen) return running.promise;

      if (options.fresh && options.isBattery) {
        const hits = pruneBudget(deviceId, now);
        if (hits.length >= BATTERY_HOURLY_BUDGET) {
          throw new CameraError('budget', 429);
        }
      }

      const startGen = generation;
      const promise = withSlot(options.priority ?? 'normal', async (): Promise<CameraFetchResult> => {
        const rawUrl = deps.resolveUrl(deviceId, imageId);
        if (!rawUrl) throw new CameraError('not-found', 404);
        const localUrl = await deps.getLocalUrl();
        const safeUrl = resolveSafeCameraUrl(rawUrl, localUrl);
        if (!safeUrl) throw new CameraError('not-allowed', 403);
        const token = await deps.getToken();

        if (options.fresh) {
          const hitTime = deps.now();
          cooldownAt.set(cooldownKeyOf(deviceId, imageId, options.isBattery), hitTime);
          if (options.isBattery) {
            const hits = pruneBudget(deviceId, hitTime);
            hits.push(hitTime);
            batteryHits.set(deviceId, hits);
          }
        }

        const fetched = await fetchUpstream(safeUrl, token);
        const updatedAt = parseCameraTimestamp(options.updatedAt) ?? new Date(deps.now()).toISOString();
        const entry: CacheEntry = { ...fetched, updatedAt, storedAt: deps.now() };
        // Never repopulate cache if camera access was revoked or the key was invalidated while in flight.
        if (generation === startGen && keyGenOf(key) === startKeyGen) {
          putCache(key, entry);
        }
        return { ...fetched, updatedAt, source: 'fresh' };
      }).finally(() => {
        if (inflight.get(key)?.promise === promise) inflight.delete(key);
      });

      inflight.set(key, { gen: startKeyGen, promise });
      return promise;
    },

    invalidate(deviceId: string, imageId: string): void {
      const key = keyOf(deviceId, imageId);
      keyGens.set(key, keyGenOf(key) + 1);
      removeCacheKey(key);
    },

    /** Bumps generation so in-flight fetches cannot repopulate cache; wipes all buffers when nobody retains access. */
    revoke(anyAllowed: boolean): void {
      generation += 1;
      if (!anyAllowed) {
        cache.clear();
        cacheBytes = 0;
        stopSweep();
      }
    },

    /** A new connection with the hub: the pictures are forgotten; a battery camera keeps its rest and its hourly budget. */
    reset(): void {
      generation += 1;
      keyGens.clear();
      cache.clear();
      cacheBytes = 0;
      stopSweep();
    },

    clear(): void {
      generation += 1;
      keyGens.clear();
      cache.clear();
      cacheBytes = 0;
      stopSweep();
      cooldownAt.clear();
      batteryHits.clear();
    },

    /** How many bytes of pictures are held in memory. */
    heldBytes(): number {
      return cacheBytes;
    },
  };
}

export type CameraService = ReturnType<typeof createCameras>;
