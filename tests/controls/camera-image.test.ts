import { describe, expect, test } from 'vitest';
import {
  MAX_CAMERA_BYTES,
  detectImageMime,
  parseCameraTimestamp,
  readBoundedImage,
  resolveSafeCameraUrl,
} from '../../src/controls/camera-image';
import { sampleBytes } from '../helpers/cameras';

function streamOf(chunks: Uint8Array[]): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
}

describe('detectImageMime', () => {
  test('recognises valid JPEG, PNG and WebP signatures', () => {
    expect(detectImageMime(sampleBytes.jpeg)).toBe('image/jpeg');
    expect(detectImageMime(sampleBytes.png)).toBe('image/png');
    expect(detectImageMime(sampleBytes.webp)).toBe('image/webp');
  });

  test('rejects short buffers, non-WebP RIFF, SVG, HTML and random bytes', () => {
    expect(detectImageMime(sampleBytes.short)).toBeNull();
    expect(detectImageMime(sampleBytes.riffNotWebp)).toBeNull();
    expect(detectImageMime(sampleBytes.svg)).toBeNull();
    expect(detectImageMime(sampleBytes.html)).toBeNull();
    expect(detectImageMime(new Uint8Array(16))).toBeNull();
  });
});

describe('resolveSafeCameraUrl', () => {
  const base = 'https://192-168-1-10.homey.homeylocal.com:443';

  test('accepts relative paths starting with a single slash and same-origin absolute URLs', () => {
    expect(resolveSafeCameraUrl('/api/image/abc', base)?.href).toBe('https://192-168-1-10.homey.homeylocal.com/api/image/abc');
    expect(resolveSafeCameraUrl('https://192-168-1-10.homey.homeylocal.com/api/image/abc?t=1', base)?.href)
      .toBe('https://192-168-1-10.homey.homeylocal.com/api/image/abc?t=1');
    expect(resolveSafeCameraUrl('/api/image/abc#frag', base)).toBeNull();
  });

  test('rejects protocol-relative URLs, traversal, backslashes, encoded slashes, control chars, userinfo and foreign origins', () => {
    for (const bad of [
      '',
      '//evil.example/a.jpg',
      '/api/../secret',
      '/api/%2e%2e/secret',
      '/api/%2E%2E/secret',
      '/api\\secret',
      '/api/%2fsecret',
      '/api/%2Fsecret',
      '/api/%5csecret',
      '/api/%5Csecret',
      '/api/img\u0000.jpg',
      '/api/img\r\n.jpg',
      'https://user:pass@192-168-1-10.homey.homeylocal.com/api/image/abc',
      'https://evil.example/api/image/abc',
      'http://192-168-1-10.homey.homeylocal.com/api/image/abc',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'data:image/png;base64,AAAA',
    ]) {
      expect(resolveSafeCameraUrl(bad, base), bad).toBeNull();
    }
  });
});

describe('parseCameraTimestamp', () => {
  test('accepts valid ISO timestamps and rejects invalid or header-unsafe strings', () => {
    expect(parseCameraTimestamp('2026-12-19T12:00:00.000Z')).toBe('2026-12-19T12:00:00.000Z');
    expect(parseCameraTimestamp('not-a-date')).toBeNull();
    expect(parseCameraTimestamp('2026-12-19T12:00:00.000Z\r\nX-Injected: 1')).toBeNull();
    expect(parseCameraTimestamp('')).toBeNull();
    expect(parseCameraTimestamp(12345)).toBeNull();
  });
});

describe('readBoundedImage', () => {
  test('reads a valid image within the byte limit and ignores declared MIME', async () => {
    const result = await readBoundedImage(streamOf([sampleBytes.jpeg]), String(sampleBytes.jpeg.length), MAX_CAMERA_BYTES);
    expect(result.type).toBe('image/jpeg');
    expect(result.bytes).toEqual(sampleBytes.jpeg);
  });

  test('rejects upfront when Content-Length exceeds the limit', async () => {
    await expect(readBoundedImage(streamOf([sampleBytes.jpeg]), String(MAX_CAMERA_BYTES + 1), MAX_CAMERA_BYTES))
      .rejects.toThrow('too-large');
  });

  test('aborts streaming when total bytes exceed the limit even without Content-Length', async () => {
    const big = new Uint8Array(64);
    await expect(readBoundedImage(streamOf([big, big]), null, 100)).rejects.toThrow('too-large');
  });

  test('rejects SVG and HTML payloads', async () => {
    await expect(readBoundedImage(streamOf([sampleBytes.svg]), null, MAX_CAMERA_BYTES)).rejects.toThrow('bad-image');
    await expect(readBoundedImage(streamOf([sampleBytes.html]), null, MAX_CAMERA_BYTES)).rejects.toThrow('bad-image');
  });
});
