import type { Capability, Device, DeviceImage } from '../../src/homey/types';
import { cap, device } from './build';

const bool = (id: string, value: boolean | null = null, partial: Partial<Capability> = {}): Capability =>
  cap(id, { type: 'boolean', setable: false, value, ...partial });
const num = (id: string, value: number | null, partial: Partial<Capability> = {}): Capability =>
  cap(id, { value, ...partial });
const press = (id: string): Capability =>
  cap(id, { type: 'boolean', getable: false, setable: true });

export const sampleImage = (overrides: Partial<DeviceImage> = {}): DeviceImage => ({
  id: 'img-main',
  title: 'Main',
  type: 'camera',
  lastUpdated: '2026-12-19T12:00:00.000Z',
  ...overrides,
});

/** Standalone camera test fixtures; kept separate from the example house and camper. */
export const cameras = {
  mains: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'cam-driveway',
      name: 'Driveway',
      deviceClass: 'camera',
      caps: [bool('alarm_motion', false), bool('alarm_tamper', false)],
      images: [sampleImage({ id: 'img-driveway', title: 'Driveway' })],
      ...overrides,
    }),
  battery: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'cam-garden',
      name: 'Garden',
      deviceClass: 'camera',
      caps: [bool('alarm_motion', false), num('measure_battery', 74, { units: '%', min: 0, max: 100 }), bool('alarm_battery', false)],
      images: [sampleImage({ id: 'img-garden', title: 'Garden' })],
      ...overrides,
    }),
  floodlight: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'cam-flood',
      name: 'Backyard',
      deviceClass: 'camera',
      caps: [
        bool('alarm_motion', true),
        bool('onoff', true, { setable: true }),
        num('dim', 0.8, { setable: true, min: 0, max: 1, units: '%' }),
      ],
      images: [sampleImage({ id: 'img-flood', title: 'Backyard' })],
      ...overrides,
    }),
  doorbellDual: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'doorbell-front',
      name: 'Front door',
      deviceClass: 'doorbell',
      caps: [bool('alarm_motion', false), press('button'), num('measure_battery', 88, { units: '%', min: 0, max: 100 })],
      images: [
        sampleImage({ id: 'img-front', title: 'Front door' }),
        sampleImage({ id: 'img-package', title: 'Package' }),
      ],
      ...overrides,
    }),
  doorbellButtonOnly: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'doorbell-simple',
      name: 'Back gate',
      deviceClass: 'doorbell',
      caps: [press('button')],
      ...overrides,
    }),
  speakerWithAlbumArt: (overrides: Partial<Device> = {}): Device =>
    device({
      id: 'speaker-art',
      name: 'Living speaker',
      deviceClass: 'speaker',
      caps: [bool('speaker_playing', true, { setable: true })],
      images: [{ id: 'albumart', title: 'Album art', type: 'albumart', lastUpdated: '2026-12-19T12:00:00.000Z' }],
      ...overrides,
    }),
};

/** Minimal valid 12+ byte image signatures for unit and smoke tests. */
export const sampleBytes = {
  jpeg: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]),
  png: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]),
  webp: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20]),
  riffNotWebp: new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x66, 0x6d, 0x74, 0x20]),
  svg: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
  html: new TextEncoder().encode('<!doctype html><html><body>hi</body></html>'),
  short: new Uint8Array([0xff, 0xd8, 0xff, 0xe0]),
};
