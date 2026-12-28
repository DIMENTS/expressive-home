import type { DeviceTileSpec, LimitRange, Limits } from '../dashboard/types';
import { TANK_LEVEL } from '../dashboard/types';
import type { Device } from '../homey/types';
import { limitKeys } from '../layout/smart';
import { tankPercent } from '../recognition/recognize';
import { shownValue } from './rules';

/** How far past its limits a value is. */
export type Level = 'warn' | 'alarm';

const past = (range: LimitRange | undefined, value: number): boolean =>
  range !== undefined && ((range.above !== undefined && value > range.above) || (range.below !== undefined && value < range.below));

/** The number a limit of a tile is about: its value as shown, or the level of a tank in percent. */
export function limitValue(spec: DeviceTileSpec, device: Device, key: string): number | null {
  const capOf = (id: string | null) => (id !== null && Object.hasOwn(device.capabilities, id) ? device.capabilities[id] : undefined);
  if (spec.kind === 'tank' && key === TANK_LEVEL) return tankPercent(capOf(spec.levelCapabilityId), capOf(spec.volumeCapabilityId), capOf(spec.capacityCapabilityId));
  return shownValue(capOf(key));
}

/**
 * Per value of the tile that has limits, how far past them it is now: alarm before attention, null when neither. A
 * number that cannot be read, or a device that is not there or unavailable, has no colour.
 */
export function limitLevels(spec: DeviceTileSpec, device: Device | undefined, limits: Limits | undefined): Record<string, Level | null> {
  if (!limits) return {};
  return Object.fromEntries(limitKeys(spec).filter((key) => Object.hasOwn(limits, key)).map((key): [string, Level | null] => {
    const value = device?.available ? limitValue(spec, device, key) : null;
    const { warn, alarm } = limits[key]!;
    return [key, value === null ? null : past(alarm, value) ? 'alarm' : past(warn, value) ? 'warn' : null];
  }));
}
