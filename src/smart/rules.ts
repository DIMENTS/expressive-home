import type { ShowRule } from '../dashboard/types';
import type { Capability, Device } from '../homey/types';
import { inPercent } from '../i18n/format';
import type { TileState } from '../ui/model/tile-view';

export type Devices = Readonly<Record<string, Device>>;

/** A number as the dashboard shows it, for a condition or a limit: a range of 0 to 1 in percent. Null when it is none. */
export function shownValue(cap: Capability | undefined): number | null {
  const value = cap?.value;
  if (!cap || typeof value !== 'number' || !Number.isFinite(value)) return null;
  return inPercent(cap) ? value * 100 : value;
}

/** Whether a number lies past a side of a condition: more than `above`, less than `below`; with both, from one to the other. */
function inRange(value: number, above: number | undefined, below: number | undefined): boolean {
  if (above !== undefined && below !== undefined) return value >= above && value <= below;
  return above !== undefined ? value > above : below !== undefined && value < below;
}

/**
 * Whether a condition holds. What cannot be told holds: a gone or unavailable device, a value that is not there, never
 * read or empty, or of another kind than the condition; better a tile too many than one that is missed. `self` is the
 * state of the tile itself, as it is drawn; null where there is none.
 */
export function holds(rule: ShowRule, devices: Devices, self: TileState | null): boolean {
  if ('self' in rule) {
    if (self === null || self === 'unavailable') return true;
    return rule.self === 'alarm' ? self === 'danger' : self === 'on' || self === 'danger';
  }
  const device = Object.hasOwn(devices, rule.value.deviceId) ? devices[rule.value.deviceId] : undefined;
  const cap = device?.available && Object.hasOwn(device.capabilities, rule.value.capabilityId) ? device.capabilities[rule.value.capabilityId] : undefined;
  const value = cap?.value;
  if (!cap || value === null || value === undefined) return true;
  if ('is' in rule) return typeof value === 'boolean' ? value === rule.is : true;
  if ('oneOf' in rule) return typeof value === 'string' ? rule.oneOf.includes(value) : true;
  const number = shownValue(cap);
  return number === null ? true : inRange(number, rule.above, rule.below);
}

/** Whether all conditions hold; none is always. */
export const allHold = (rules: readonly ShowRule[] | undefined, devices: Devices, self: TileState | null): boolean =>
  (rules ?? []).every((rule) => holds(rule, devices, self));
