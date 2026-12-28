import type { Camera } from '../../controls/camera';
import type { CameraRefreshMode } from '../../dashboard/types';
import type { DeviceImage } from '../../homey/types';
import type { Translate } from '../../i18n/index';

export const CAMERA_DEBOUNCE_MS = 5_000;
export const CAMERA_COOLDOWN_MS = 5_000;
export const CAMERA_INTERVAL_MS = 10_000;
export const CAMERA_DETAIL_INTERVAL_MS = 2_000;
export const CAMERA_BACKOFF_MS = [10_000, 30_000, 60_000, 120_000] as const;

export function resolveCameraImage(camera: Camera, preferredId?: string): DeviceImage | null {
  if (camera.images.length === 0) return null;
  if (preferredId) {
    const match = camera.images.find((image) => image.id === preferredId);
    if (match) return match;
  }
  return camera.images[0]!;
}

export function effectiveRefreshMode(camera: Camera, configured?: CameraRefreshMode): 'passive' | 'interval' | 'manual' {
  if (configured === 'passive' || configured === 'interval' || configured === 'manual') return configured;
  return camera.isBattery ? 'passive' : 'interval';
}

export function cameraImagePath(
  deviceId: string,
  imageId: string,
  options: { fresh?: boolean; priority?: 'normal' | 'high'; version: number },
): string {
  const params = new URLSearchParams();
  if (options.fresh) params.set('fresh', '1');
  if (options.priority === 'high') params.set('priority', 'high');
  params.set('v', String(options.version));
  return `api/camera/${encodeURIComponent(deviceId)}/${encodeURIComponent(imageId)}?${params.toString()}`;
}

export function isBudgetError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const record = error as { statusCode?: unknown; status?: unknown; code?: unknown; message?: unknown };
  return (
    record.statusCode === 429
    || record.status === 429
    || record.code === 'camera-budget'
    || (typeof record.message === 'string' && record.message.includes('camera-budget'))
  );
}

export function cameraAgeText(timestamp: string | number | null, now: number, t: Translate): string | null {
  if (timestamp === null) return null;
  const ms = typeof timestamp === 'number' ? timestamp : Date.parse(timestamp);
  if (!Number.isFinite(ms)) return null;
  const seconds = Math.max(0, Math.floor((now - ms) / 1000));
  if (seconds < 5) return t('camera.age.now');
  if (seconds < 60) return t('camera.age.seconds', { n: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('camera.age.minutes', { n: minutes });
  const hours = Math.floor(minutes / 60);
  return t('camera.age.hours', { n: hours });
}

export function cameraAltText(name: string, timestamp: string | number | null, now: number, t: Translate): string {
  const age = cameraAgeText(timestamp, now, t);
  return age ? t('camera.alt', { name, age }) : t('camera.altPlain', { name });
}
