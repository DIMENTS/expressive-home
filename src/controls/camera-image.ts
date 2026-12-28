// Shared camera image validation and bounded streaming reader used by both the home server and browser client.

export const MAX_CAMERA_BYTES = 4 * 1024 * 1024;

export type CameraMime = 'image/jpeg' | 'image/png' | 'image/webp';
export type CameraSource = 'cache' | 'fresh' | 'stale';

export interface CameraImageData {
  bytes: Uint8Array;
  type: CameraMime;
  updatedAt: string | null;
  source?: CameraSource;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] as const;
const RIFF_SIG = [0x52, 0x49, 0x46, 0x46] as const;
const WEBP_SIG = [0x57, 0x45, 0x42, 0x50] as const;

const matchesAt = (bytes: Uint8Array, offset: number, sig: readonly number[]): boolean =>
  sig.every((byte, index) => bytes[offset + index] === byte);

/** Detects JPEG, PNG or WebP purely from at least 12 leading magic bytes. Never trusts declared MIME types. */
export function detectImageMime(bytes: Uint8Array): CameraMime | null {
  if (bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (matchesAt(bytes, 0, PNG_SIG)) return 'image/png';
  if (matchesAt(bytes, 0, RIFF_SIG) && matchesAt(bytes, 8, WEBP_SIG)) return 'image/webp';
  return null;
}

const hasControlChar = (value: string): boolean => {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

/** Validates a camera image URL against the known Homey origin, rejecting traversal, encoded slashes and foreign hosts. */
export function resolveSafeCameraUrl(rawUrl: string, baseUrl: string): URL | null {
  if (typeof rawUrl !== 'string' || rawUrl === '' || hasControlChar(rawUrl)) return null;
  if (rawUrl.includes('\\') || rawUrl.includes('#') || rawUrl.includes('..')) return null;
  if (/%2e|%2f|%5c/i.test(rawUrl)) return null;

  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return null;
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') return null;

  if (rawUrl.startsWith('/')) {
    if (rawUrl.startsWith('//')) return null;
    try {
      const resolved = new URL(rawUrl, base.origin);
      if (resolved.origin !== base.origin || resolved.username !== '' || resolved.password !== '') return null;
      return resolved;
    } catch {
      return null;
    }
  }

  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username !== '' || parsed.password !== '') return null;
    if (parsed.origin !== base.origin) return null;
    return parsed;
  } catch {
    return null;
  }
}

/** Validates an upstream timestamp before exposing it in an HTTP header or UI label. */
export function parseCameraTimestamp(value: unknown): string | null {
  if (typeof value !== 'string' || value === '' || value.includes('\r') || value.includes('\n')) return null;
  return Number.isFinite(Date.parse(value)) ? value : null;
}

/** Reads an image body while enforcing Content-Length and streaming byte caps, then verifies magic bytes. */
export async function readBoundedImage(
  body: ReadableStream<Uint8Array> | null,
  contentLengthHeader: string | null | undefined,
  maxBytes = MAX_CAMERA_BYTES,
  signal?: AbortSignal,
): Promise<{ bytes: Uint8Array; type: CameraMime }> {
  if (contentLengthHeader) {
    const declared = Number(contentLengthHeader);
    if (Number.isFinite(declared) && declared > maxBytes) {
      await body?.cancel().catch(() => {});
      throw new Error('too-large');
    }
  }
  if (!body) throw new Error('bad-image');

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new Error('aborted');
      }
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.length === 0) continue;
      total += value.length;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error('too-large');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }

  const type = detectImageMime(bytes);
  if (!type) throw new Error('bad-image');
  return { bytes, type };
}
