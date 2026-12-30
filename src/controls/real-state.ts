import { isDeviceTile, type DeviceTileSpec, type TileSpec } from '../dashboard/types';
import { baseIdOf } from '../homey/map';
import type { Capability, Device } from '../homey/types';
import { ALARM_ACTIVITY, ALARM_DANGER } from '../recognition/table';
import { applianceOf } from './appliance';
import { cameraOf } from './camera';
import { carOf } from './car';
import { chargerOf } from './charger';
import { cookingOf } from './cooking';
import { GUARDED_VALUES, isGuarded } from './danger';
import { fridgeOf } from './fridge';
import { guardOf } from './guard';
import { mowerOf } from './mower';

// The one rule for where the dashboard says a state itself, whatever a theme, a template or a widget draws there:
// an open door never looks shut. Everything that draws a tile, a value or a point in a way of its own asks here.

/**
 * Why: `guard` a lock, a garage door or an alarm; `value` one value of one of those, also when it can only be read;
 * `guarded` something else that is never done with one tap; `alarm` what a sensor or the door of a fridge raises;
 * `car-lock` the lock of a car.
 */
export type RealWhy = 'guard' | 'value' | 'guarded' | 'alarm' | 'car-lock';
export interface RealState { capabilityId: string; baseId: string; why: RealWhy }

const ALARMS: readonly string[] = [...ALARM_DANGER, ...ALARM_ACTIVITY];

/** How some garage doors tell where they are: as a cover. */
const AS_COVER: readonly string[] = ['windowcoverings_closed', 'windowcoverings_set', 'windowcoverings_state'];
/** What tells one state in more than one way; only by its plain name, for "onoff.light" is a switch of something else. */
const SAME_STATE: readonly (readonly string[])[] = [
  ['garagedoor_closed', ...AS_COVER],
  ['evcharger_charging_state', 'evcharger_charging', 'onoff'],
  ['mower_state', 'docked', 'onoff'],
  ['operational_state', 'alarm_running', 'onoff'],
];

const real = (cap: Capability | null | undefined, why: RealWhy): RealState | null => (cap ? { capabilityId: cap.id, baseId: cap.baseId, why } : null);
/** What is pressed says nothing of how it is. */
const isPress = (cap: Capability): boolean => cap.baseId === 'button' || (cap.type === 'boolean' && !cap.getable && cap.baseId !== 'onoff');
/** Whether anything of a device is guarded: its state is then what that did. */
const hasGuarded = (device: Device): boolean => device.capabilityOrder.some((id) => isGuarded(device, id));
/** The state of what is never switched, started or stopped with one tap; nobody can touch one that only tells. */
const guarded = (device: Device, ...told: (Capability | null | undefined)[]): RealState | null => (hasGuarded(device) ? real(told.find(Boolean), 'guarded') : null);

/** The line under the name on a tile of several values: the first choice or text of the device that can be read. */
export function statusOf(device: Device): Capability | undefined {
  return device.capabilityOrder.map((id) => device.capabilities[id]).find((cap) => cap !== undefined && cap.getable && (cap.type === 'enum' || cap.type === 'string'));
}

/** The state of one value, for a block, a widget or a point on a plan. The name of a value goes before what can be done with it. */
export function realValueOf(device: Device, capabilityId: string): RealState | null {
  const cap = Object.hasOwn(device.capabilities, capabilityId) ? device.capabilities[capabilityId] : undefined;
  if (!cap) return null;
  if (GUARDED_VALUES.includes(cap.baseId) || (device.deviceClass === 'garagedoor' && AS_COVER.includes(cap.baseId))) return real(cap, 'value');
  // the door of a fridge may tell that it is open as a fault
  if (ALARMS.includes(cap.baseId) || fridgeOf(device)?.door?.id === cap.id) return real(cap, 'alarm');
  return isGuarded(device, cap.id) && !isPress(cap) ? real(cap, 'guarded') : null;
}

/** The state the dashboard says itself on a tile; null when there is none. A tile of several values has one per value: see `mayBeFree`. */
export function realStateOf(spec: DeviceTileSpec, device: Device): RealState | null {
  const ofValue = (id: string | null): RealState | null => (id === null ? null : realValueOf(device, id));
  switch (spec.kind) {
    case 'guard': return real(guardOf(device)?.cap, 'guard');
    case 'generic': case 'sensor': case 'button': return ofValue(spec.capabilityId);
    case 'light': case 'switch': return ofValue(spec.onoffCapabilityId);
    case 'fridge': return real(fridgeOf(device)?.door, 'alarm');
    case 'car': return real(carOf(device)?.lock, 'car-lock');
    case 'charger': {
      const charger = chargerOf(device);
      return guarded(device, charger?.state, charger?.charging, charger?.onoff);
    }
    case 'mower': {
      const mower = mowerOf(device);
      return guarded(device, mower?.state, mower?.onoff, mower?.docked);
    }
    case 'appliance': {
      const appliance = applianceOf(device);
      return guarded(device, appliance?.operational, appliance?.running, appliance?.onoff);
    }
    case 'cooking': {
      const cooking = cookingOf(device);
      // a switch that never tells comes after what does
      return guarded(device, cooking?.onoff?.getable ? cooking.onoff : null, ...(cooking?.zones ?? []), cooking?.operational, cooking?.onoff, cooking?.mode);
    }
    default: return null;
  }
}

/** Whether something inside would say the same as what the dashboard says there itself. */
export function readsRealState({ capabilityId, baseId }: RealState, other: string): boolean {
  return other === capabilityId || (other === baseIdOf(other) && SAME_STATE.some((names) => names.includes(baseId) && names.includes(other)));
}

/**
 * Whether a tile may be drawn in another way than its own. A flow button may: it has no device, and no state to say. So may a
 * camera: what it has to say lies on its picture, over whatever is drawn around that. Not a widget; not several values of which
 * one has a state to say, for there is room for one; and not a device that is gone, or a lock or a camera that is none now.
 */
export function mayBeFree(spec: TileSpec, device: Device | undefined): boolean {
  if (spec.kind === 'flow') return true;
  if (!isDeviceTile(spec) || !device) return false;
  switch (spec.kind) {
    case 'camera': return cameraOf(device) !== null;
    case 'guard': return realStateOf(spec, device) !== null;
    case 'multi': return [...spec.capabilityIds, statusOf(device)?.id].every((id) => id === undefined || realValueOf(device, id) === null);
    default: return true;
  }
}
