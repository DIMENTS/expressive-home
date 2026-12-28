import type { Capability, Device, DeviceImage } from '../homey/types';
import { find, yesNo } from './find';
import { MEDIA_CLASSES } from './media';

export interface Camera {
  images: DeviceImage[];
  motion: Capability | null;
  tamper: Capability | null;
  ring: Capability | null;
  light: Capability | null;
  dim: Capability | null;
  battery: Capability | null;
  lowBattery: Capability | null;
  isBattery: boolean;
  isDoorbell: boolean;
}

export interface CameraState {
  motion: boolean;
  tamper: boolean;
  battery: number | null;
  lowBattery: boolean;
  lightOn: boolean | null;
}

const isAlbumArt = (image: DeviceImage): boolean =>
  image.type === 'albumart' || image.id === 'albumart';

/** Recognises cameras, doorbells with images, and non-media devices exposing camera images. */
export function cameraOf(device: Device): Camera | null {
  if (device.deviceClass === 'light' || device.deviceClass === 'socket' || MEDIA_CLASSES.includes(device.deviceClass)) {
    return null;
  }
  const images = (device.images ?? []).filter((image) => !isAlbumArt(image));
  const isCamera = device.deviceClass === 'camera';
  const isDoorbell = device.deviceClass === 'doorbell';
  if (!isCamera && images.length === 0) return null;

  const battery = find(device, 'measure_battery', { type: 'number' }) ?? null;
  const lowBattery = find(device, 'alarm_battery', { type: 'boolean' }) ?? null;
  return {
    images,
    motion: find(device, 'alarm_motion', { type: 'boolean' }) ?? null,
    tamper: find(device, 'alarm_tamper', { type: 'boolean' }) ?? null,
    ring: find(device, 'button', { type: 'boolean', setable: true }) ?? null,
    light: find(device, 'onoff', { type: 'boolean', setable: true }) ?? null,
    dim: find(device, 'dim', { type: 'number', setable: true }) ?? null,
    battery,
    lowBattery,
    isBattery: battery !== null || lowBattery !== null,
    isDoorbell,
  };
}

/** A device as one without the right to view cameras sees it: its camera pictures without their names or times, album art as it is. */
export function withoutCameraDetails(device: Device): Device {
  if (!device.images?.some((image) => !isAlbumArt(image))) return device;
  return { ...device, images: device.images.map((image) => (isAlbumArt(image) ? image : { ...image, title: '', lastUpdated: null })) };
}

/** Whether any device of a hub is a camera. */
export function anyCamera(devices: Record<string, Device>): boolean {
  return Object.values(devices).some((device) => cameraOf(device) !== null);
}

export function cameraState(camera: Camera): CameraState {
  const batteryValue = camera.battery?.value;
  return {
    motion: camera.motion ? yesNo(camera.motion) === true : false,
    tamper: camera.tamper ? yesNo(camera.tamper) === true : false,
    battery: typeof batteryValue === 'number' && Number.isFinite(batteryValue) ? batteryValue : null,
    lowBattery: camera.lowBattery ? yesNo(camera.lowBattery) === true : false,
    lightOn: camera.light?.getable ? yesNo(camera.light) : null,
  };
}

/** Battery cameras default to passive mode so background refreshes never wake them unnecessarily. */
export function defaultRefreshMode(camera: Camera): 'passive' | 'interval' {
  return camera.isBattery ? 'passive' : 'interval';
}
