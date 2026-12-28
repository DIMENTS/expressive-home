import { expect, test } from 'vitest';
import { CAMERA_LONGER_S, cameraLeft, cameraLonger, receiveCamera } from '../../src/wall/camera';

// A camera that a flow shows on a wall tablet: which one, since when, and until when.

test('a new camera takes the place of the one before; the same one again only gives it more time', () => {
  const first = receiveCamera(null, { deviceId: 'door', for: 30 }, 1000);
  expect(first).toEqual({ deviceId: 'door', at: 1000, until: 31_000 });
  // the same, sooner over: it stays as long as it would
  expect(receiveCamera(first, { deviceId: 'door', for: 10 }, 5000)).toEqual(first);
  // the same, longer: longer, and still from when it first came
  expect(receiveCamera(first, { deviceId: 'door', for: 60 }, 5000)).toEqual({ deviceId: 'door', at: 1000, until: 65_000 });
  // until somebody taps Close wins, either way round
  const closing = receiveCamera(first, { deviceId: 'door', for: 'ok' }, 5000);
  expect(closing).toEqual({ deviceId: 'door', at: 1000, until: null });
  expect(receiveCamera(closing, { deviceId: 'door', for: 300 }, 9000)).toEqual(closing);
  // another one takes its place
  expect(receiveCamera(closing, { deviceId: 'drive', for: 300 }, 9000)).toEqual({ deviceId: 'drive', at: 9000, until: 309_000 });
  // one whose time is over is gone: the same again is new
  expect(receiveCamera(first, { deviceId: 'door', for: 10 }, 31_000)).toEqual({ deviceId: 'door', at: 31_000, until: 41_000 });
});

test('longer is half a minute more, and never more than five minutes from now', () => {
  expect(CAMERA_LONGER_S).toBe(30);
  const shown = { deviceId: 'door', at: 0, until: 20_000 };
  expect(cameraLonger(shown, 10_000)).toEqual({ deviceId: 'door', at: 0, until: 50_000 });
  // over already, by a hair: from now
  expect(cameraLonger(shown, 25_000)).toEqual({ deviceId: 'door', at: 0, until: 55_000 });
  expect(cameraLonger({ ...shown, until: 295_000 }, 10_000)).toEqual({ deviceId: 'door', at: 0, until: 310_000 });
  // until somebody taps Close needs no more
  expect(cameraLonger({ ...shown, until: null }, 10_000)).toEqual({ ...shown, until: null });
});

test('how long a camera still stays, in whole seconds', () => {
  const shown = { deviceId: 'door', at: 0, until: 90_000 };
  expect(cameraLeft(shown, 0)).toBe(90);
  expect(cameraLeft(shown, 89_001)).toBe(1);
  expect(cameraLeft(shown, 100_000)).toBe(0);
  expect(cameraLeft({ ...shown, until: null }, 1e12)).toBeNull();
});
