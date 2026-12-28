import { applianceOf } from '../controls/appliance';
import { cameraOf } from '../controls/camera';
import { isCar } from '../controls/car';
import { chargerOf } from '../controls/charger';
import { climateOf } from '../controls/climate';
import { cookingOf } from '../controls/cooking';
import { fanOf } from '../controls/fan';
import { fridgeOf } from '../controls/fridge';
import { humidityOf } from '../controls/humidity';
import { mowerOf } from '../controls/mower';
import { vacuumOf } from '../controls/vacuum';
import { coverOf } from '../controls/cover';
import { isGuarded } from '../controls/danger';
import { guardOf } from '../controls/guard';
import { mediaOf, MEDIA_CLASSES } from '../controls/media';
import type { Capability, Device } from '../homey/types';
import { findCapability, firstByBaseId, isMinor, isTank, mainValues } from '../recognition/recognize';
import { CLIMATE_CLASSES, CLIMATE_VALUES, SECURITY_ALARMS, SECURITY_CLASSES } from '../recognition/table';
import type { HouseKind, SectionKind, TileSpec } from './types';

function caps(device: Device): Capability[] {
  return device.capabilityOrder.map((id) => device.capabilities[id]).filter((c): c is Capability => c !== undefined);
}

/** The capability a tap toggles: the settable one called exactly `onoff`, otherwise the first settable derived one. */
function toggleCapability(device: Device): Capability | undefined {
  const settable = caps(device).filter((c) => c.baseId === 'onoff' && c.setable && !isGuarded(device, c.id));
  return settable.find((c) => c.id === 'onoff') ?? settable[0];
}

function setableOnoff(device: Device): boolean {
  return toggleCapability(device) !== undefined;
}

/** A settable onoff makes a switch for lights, sockets and devices with few readings; a relay buried among many readings does not. */
function isSwitch(device: Device): boolean {
  return setableOnoff(device) && (device.deviceClass === 'light' || device.deviceClass === 'socket' || mainValues(device).length < 3);
}

function securityAlarm(device: Device): Capability | undefined {
  return caps(device).find((c) => SECURITY_ALARMS.includes(c.baseId));
}

/** What is said of it first; after this the order counts. */
const PLAIN_CLASSES: readonly string[] = ['light', 'socket'];
const DOORS: readonly string[] = ['lock', 'garagedoor', 'homealarm'];
const COVER_CLASSES: readonly string[] = ['curtain', 'blinds', 'sunshade', 'shutterblinds', 'windowcoverings'];
const CAMERA_CLASSES: readonly string[] = ['camera', 'doorbell'];

/** Which of the kinds of a house a device is, by what it can do; null for any other device. */
export function houseKind(device: Device): HouseKind | null {
  // a plug its owner told Homey Energy is a charge point is one
  if (device.deviceClass === 'socket' && chargerOf(device)) return 'charger';
  if (PLAIN_CLASSES.includes(device.deviceClass)) return null;
  // a car has a temperature, windows, a lock or a speaker too; a charge point a switch
  if (isCar(device)) return 'car';
  if (chargerOf(device)) return 'charger';
  // a camera or a doorbell with a picture is one; anything else that also has a picture stays what it mainly is
  const camera = cameraOf(device) !== null;
  if (camera && CAMERA_CLASSES.includes(device.deviceClass)) return 'camera';
  const guard = guardOf(device);
  // a lock of something that is mainly something else comes last
  if (guard && (DOORS.includes(device.deviceClass) || guard.kind !== 'lock')) return 'guard';
  if (applianceOf(device)) return 'appliance';
  if (cookingOf(device)) return 'cooking';
  if (fridgeOf(device)) return 'fridge';
  if (vacuumOf(device)) return 'vacuum';
  if (mowerOf(device)) return 'mower';
  if (climateOf(device)) return 'climate';
  if (humidityOf(device)) return 'humidity';
  if (fanOf(device)) return 'fan';
  if (coverOf(device)) return 'cover';
  if (mediaOf(device)) return 'media';
  return guard ? 'guard' : camera ? 'camera' : null;
}

const HOUSE_SECTIONS: Record<HouseKind, Exclude<SectionKind, 'flows'>> = {
  climate: 'climate', cover: 'covers', media: 'media', guard: 'security', fan: 'climate', vacuum: 'household', appliance: 'household', charger: 'vehicles', car: 'vehicles',
  mower: 'household', fridge: 'household', cooking: 'household', humidity: 'climate', camera: 'cameras',
};

export function sectionFor(device: Device): Exclude<SectionKind, 'flows'> {
  if (device.deviceClass === 'light') return 'lights';
  const kind = houseKind(device);
  if (kind) return HOUSE_SECTIONS[kind];
  if (DOORS.includes(device.deviceClass)) return 'security';
  if (COVER_CLASSES.includes(device.deviceClass)) return 'covers';
  if (MEDIA_CLASSES.includes(device.deviceClass)) return 'media';
  if (isTank(device)) return 'water';
  if (SECURITY_CLASSES.includes(device.deviceClass) || securityAlarm(device)) return 'security';
  // A switch that also reports its own temperature stays a switch; only other devices count as climate by value.
  const firstValue = mainValues(device)[0];
  if (CLIMATE_CLASSES.includes(device.deviceClass) || (firstValue && !isSwitch(device) && CLIMATE_VALUES.includes(firstValue.baseId))) return 'climate';
  if (isSwitch(device)) return 'switches';
  // a plug that is not switched off with one tap, such as that of a fridge, is still a plug
  if (caps(device).some((c) => c.baseId === 'onoff' && c.setable) && mainValues(device).length < 3) return 'switches';
  return 'other';
}

export function tilesFor(device: Device): TileSpec[] {
  const kind = houseKind(device);
  if (kind === 'camera') return [{ kind: 'camera', id: `${device.id}:camera`, deviceId: device.id, size: 'wide', rows: 2 }];
  return kind ? [{ kind, id: `${device.id}:${kind}`, deviceId: device.id, size: 'single' }] : plainTilesFor(device);
}

/** The tiles of the values of a device, whatever else it is. */
export function plainTilesFor(device: Device): TileSpec[] {
  const id = device.id;
  const dim = caps(device).find((c) => c.baseId === 'dim' && c.setable);
  if (device.deviceClass === 'light' && dim) {
    return [{ kind: 'light', id: `${id}:light`, deviceId: id, size: 'wide', onoffCapabilityId: toggleCapability(device)?.id ?? null, dimCapabilityId: dim.id }];
  }
  const toggle = toggleCapability(device);
  if (toggle && isSwitch(device)) {
    // The one detail value of a switch: its power when known, otherwise its first main value.
    const detail = firstByBaseId(device, 'measure_power') ?? mainValues(device)[0];
    return [{ kind: 'switch', id: `${id}:switch`, deviceId: id, size: 'single', onoffCapabilityId: toggle.id, detailCapabilityId: detail?.id ?? null }];
  }
  if (isTank(device)) {
    return [{
      kind: 'tank', id: `${id}:tank`, deviceId: id, size: 'single',
      levelCapabilityId: findCapability(device, 'tank.level')?.id ?? null,
      volumeCapabilityId: findCapability(device, 'tank.volume')?.id ?? null,
      capacityCapabilityId: findCapability(device, 'tank.capacity')?.id ?? null,
    }];
  }
  const alarm = securityAlarm(device);
  if (alarm) return [{ kind: 'generic', id: `${id}:generic`, deviceId: id, size: 'single', capabilityId: alarm.id }];
  const all = caps(device);
  const button = all.find((c) => c.baseId === 'button' && !isGuarded(device, c.id));
  if (button && all.every((c) => c.baseId === 'button' || isMinor(c.baseId))) {
    return [{ kind: 'button', id: `${id}:button`, deviceId: id, size: 'single', capabilityId: button.id }];
  }
  const values = mainValues(device);
  if (values.length >= 1 && values.length <= 2) {
    return values.map((c): TileSpec => ({
      kind: 'sensor', id: `${id}:${c.id}`, deviceId: id, size: 'single', capabilityId: c.id, showCapabilityTitle: values.length === 2,
    }));
  }
  if (values.length >= 3) {
    return [{ kind: 'multi', id: `${id}:multi`, deviceId: id, size: 'wide', capabilityIds: values.slice(0, 3).map((c) => c.id) }];
  }
  const readable = all.find((c) => c.getable && !isMinor(c.baseId));
  return [{ kind: 'generic', id: `${id}:generic`, deviceId: id, size: 'single', capabilityId: readable?.id ?? null }];
}
