import { describe, expect, test } from 'vitest';
import { anyCamera, cameraOf, cameraState, defaultRefreshMode, withoutCameraDetails } from '../../src/controls/camera';
import { cap, device } from '../helpers/build';
import { cameras, sampleImage } from '../helpers/cameras';

describe('cameraOf', () => {
  test('recognises mains, battery, floodlight cameras and doorbells with images', () => {
    const mains = cameraOf(cameras.mains());
    expect(mains).not.toBeNull();
    expect(mains?.isBattery).toBe(false);
    expect(mains?.isDoorbell).toBe(false);
    expect(mains?.images).toHaveLength(1);
    expect(defaultRefreshMode(mains!)).toBe('interval');

    const battery = cameraOf(cameras.battery());
    expect(battery?.isBattery).toBe(true);
    expect(battery?.battery?.value).toBe(74);
    expect(defaultRefreshMode(battery!)).toBe('passive');

    const flood = cameraOf(cameras.floodlight());
    expect(flood?.light?.id).toBe('onoff');
    expect(flood?.dim?.id).toBe('dim');
    expect(cameraState(flood!)).toMatchObject({ motion: true, lightOn: true });

    const doorbell = cameraOf(cameras.doorbellDual());
    expect(doorbell?.isDoorbell).toBe(true);
    expect(doorbell?.isBattery).toBe(true);
    expect(doorbell?.ring?.id).toBe('button');
    expect(doorbell?.images.map((img) => img.id)).toEqual(['img-front', 'img-package']);
    expect(defaultRefreshMode(doorbell!)).toBe('passive');
  });

  test('recognises a non-media device with explicit camera images', () => {
    const custom = device({
      id: 'cam-custom',
      name: 'Gate hub',
      deviceClass: 'other',
      caps: [cap('alarm_motion', { type: 'boolean', value: false })],
      images: [sampleImage({ id: 'img-gate', type: 'camera' })],
    });
    expect(cameraOf(custom)?.images).toHaveLength(1);
  });

  test('excludes button-only doorbells, album art on speakers, lights and sockets', () => {
    expect(cameraOf(cameras.doorbellButtonOnly())).toBeNull();
    expect(cameraOf(cameras.speakerWithAlbumArt())).toBeNull();
    expect(cameraOf(device({ id: 'l1', deviceClass: 'light', images: [sampleImage()] }))).toBeNull();
    expect(cameraOf(device({ id: 's1', deviceClass: 'socket', images: [sampleImage()] }))).toBeNull();
  });

  test('filters albumart entries out of camera devices', () => {
    const mixed = cameras.mains({
      images: [
        sampleImage({ id: 'img-main', type: 'camera' }),
        sampleImage({ id: 'albumart', type: 'albumart' }),
      ],
    });
    expect(cameraOf(mixed)?.images.map((img) => img.id)).toEqual(['img-main']);
  });
});

test('a hub has cameras when one of its devices is one; a speaker with album art is none', () => {
  const speaker = device({ id: 'sp', name: 'Speaker', deviceClass: 'speaker', caps: [], images: [sampleImage({ id: 'albumart', type: 'albumart' })] });
  expect(anyCamera({})).toBe(false);
  expect(anyCamera({ sp: speaker })).toBe(false);
  expect(anyCamera({ sp: speaker, cam: cameras.mains() })).toBe(true);
});

test('without the right to view cameras a device keeps its pictures, but not their names or times; album art stays as it is', () => {
  const hidden = withoutCameraDetails(cameras.mains());
  expect(hidden.images).toEqual([{ id: 'img-driveway', title: '', type: 'camera', lastUpdated: null }]);
  expect(cameraOf(hidden)).not.toBeNull();
  const art = sampleImage({ id: 'albumart', title: 'Cover', type: 'albumart' });
  const doorbell = cameras.mains({ id: 'bell', deviceClass: 'doorbell', images: [sampleImage({ id: 'img-door', title: 'Door' }), art] });
  expect(withoutCameraDetails(doorbell).images).toEqual([{ id: 'img-door', title: '', type: 'camera', lastUpdated: null }, art]);
  const speaker = device({ id: 'sp', name: 'Speaker', deviceClass: 'speaker', caps: [], images: [art] });
  expect(withoutCameraDetails(speaker)).toBe(speaker);
  const lamp = device({ id: 'l', name: 'Lamp', deviceClass: 'light', caps: [] });
  expect(withoutCameraDetails(lamp)).toBe(lamp);
});
