// A camera that a flow on the hub shows on a wall tablet: which one, since when, and until when.

import type { MessageFor } from './message';

/** How much longer a camera stays when somebody asks for it, in seconds. */
export const CAMERA_LONGER_S = 30;
/** The longest a camera stays from now when somebody asks for longer, in seconds. */
const MOST_LONGER_S = 300;

/** A camera on the page: which device, when it came, and until when it stays; null: until somebody taps Close. */
export interface ShownCamera {
  deviceId: string;
  at: number;
  until: number | null;
}

/** What is shown once a camera came: another one takes the place of the one before; the same one again only stays longer. */
export function receiveCamera(shown: ShownCamera | null, camera: { deviceId: string; for: MessageFor }, now: number): ShownCamera {
  const until = camera.for === 'ok' ? null : now + camera.for * 1000;
  if (!shown || shown.deviceId !== camera.deviceId || (shown.until !== null && shown.until <= now)) return { deviceId: camera.deviceId, at: now, until };
  return { ...shown, until: shown.until === null || until === null ? null : Math.max(shown.until, until) };
}

/** Half a minute more, from now when it is over; never more than five minutes from now. */
export function cameraLonger(shown: ShownCamera, now: number): ShownCamera {
  if (shown.until === null) return shown;
  return { ...shown, until: Math.min(Math.max(shown.until, now) + CAMERA_LONGER_S * 1000, now + MOST_LONGER_S * 1000) };
}

/** How many seconds a camera still stays, rounded up; null: until somebody taps Close. */
export function cameraLeft(shown: ShownCamera, now: number): number | null {
  return shown.until === null ? null : Math.max(0, Math.ceil((shown.until - now) / 1000));
}
