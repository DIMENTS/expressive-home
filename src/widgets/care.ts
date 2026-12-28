import { chargerOf } from '../controls/charger';
import type { Device } from '../homey/types';
import { firstByBaseId, hasLowBattery, isHomeBattery } from '../recognition/recognize';
import { BATTERY, LOW_BATTERY_PERCENT } from '../recognition/table';
import { isCar } from '../controls/car';
import type { WidgetSettingValue } from '../dashboard/types';
import { groupIds } from './more';

/** The limits "Batterij bijna leeg onder" offers, in percent. */
export const CARE_BELOW: readonly number[] = [10, 15, 20, 30];
/** The same limit as the tiles. */
export const CARE_BELOW_DEFAULT = LOW_BATTERY_PERCENT;

/** One device that asks for attention: it does not answer, or its battery is low. */
export interface CareItem {
  device: Device;
  reason: 'unavailable' | 'battery';
  /** Its battery in whole percent, where it tells one. */
  level: number | null;
  /** What Homey says of a device that does not answer, where it says something. */
  message: string | null;
}

export interface CareOptions {
  /** The battery limit in percent; anything but one of CARE_BELOW is the default. */
  below?: number;
  /** Whether devices that do not answer count; on unless switched off. */
  unresponsive?: boolean;
  /** Devices that never count. */
  skip?: readonly string[];
}

/** A home battery, a car or a charge point is used, not maintained: a low charge there is no task. */
const neverCounts = (device: Device): boolean => isHomeBattery(device) || isCar(device) || chargerOf(device) !== null;

function levelOf(device: Device): number | null {
  const value = firstByBaseId(device, BATTERY.level)?.value;
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : null;
}

const byName = (a: CareItem, b: CareItem): number => a.device.name.localeCompare(b.device.name) || a.device.id.localeCompare(b.device.id);

function order(a: CareItem, b: CareItem): number {
  if (a.reason !== b.reason) return a.reason === 'unavailable' ? -1 : 1;
  if (a.reason === 'battery' && a.level !== b.level) {
    if (a.level === null) return 1;
    if (b.level === null) return -1;
    return a.level - b.level;
  }
  return byName(a, b);
}

/**
 * The devices that ask for attention: first those that do not answer, then the lowest battery. A device is listed once, as
 * not answering when it does not; the battery rule is the one of the tiles, with the limit chosen here.
 */
export function careList(devices: Iterable<Device>, options: CareOptions = {}): CareItem[] {
  const below = options.below !== undefined && CARE_BELOW.includes(options.below) ? options.below : CARE_BELOW_DEFAULT;
  const unresponsive = options.unresponsive !== false;
  const skip = new Set(options.skip ?? []);
  const items: CareItem[] = [];
  for (const device of devices) {
    if (skip.has(device.id) || neverCounts(device)) continue;
    if (unresponsive && !device.available) {
      items.push({ device, reason: 'unavailable', level: levelOf(device), message: device.unavailableMessage?.trim() || null });
    } else if (hasLowBattery(device, below)) {
      items.push({ device, reason: 'battery', level: levelOf(device), message: null });
    }
  }
  return items.sort(order);
}

/** What the settings of a placed maintenance widget ask: the limit is kept as text, as a dropdown keeps it. */
export function careOptions(settings: Readonly<Record<string, WidgetSettingValue>>): Required<CareOptions> {
  const below = Number(settings['below']);
  return { below: CARE_BELOW.includes(below) ? below : CARE_BELOW_DEFAULT, unresponsive: settings['unresponsive'] !== false, skip: groupIds(settings['skip']) };
}
