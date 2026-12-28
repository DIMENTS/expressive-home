import type { Device } from '../homey/types';
import type { Mood } from '../widgets/moods';
import { isCar } from './car';
import { HEATS_FOOD } from './cooking';
import { isGuarded } from './danger';
import { mowerOf } from './mower';

/** A device of a mood that makes the mood never one tap; its name, or null when the page does not know it. */
export interface MoodGuard { deviceId: string; name: string | null }

/** Kinds of device that are guarded as a whole: whatever a mood sets of them, nobody can tell what it does. */
const GUARDED_KINDS: readonly string[] = ['lock', 'garagedoor', 'homealarm', ...HEATS_FOOD];

/** Whether something of this device can be dangerous to set: a guarded kind, or any of its capabilities guarded. */
const guardedKind = (device: Device): boolean =>
  GUARDED_KINDS.includes(device.deviceClass) || isCar(device) || mowerOf(device) !== null
  || Object.keys(device.capabilities).some((capabilityId) => isGuarded(device, capabilityId));

/** Whether this state of the device is one the page knows and can set. */
const knownState = (device: Device, capabilityId: string): boolean =>
  Object.hasOwn(device.capabilities, capabilityId) && device.capabilities[capabilityId]!.setable;

/**
 * The devices of a mood that make it ask first, in the order of the mood. A device is guarded when it is of a guarded
 * kind, when a state it sets is guarded, and, unlike for one command, in doubt: a state that is unknown or cannot be
 * set, no state at all, a device the page does not know, or devices that cannot be read at all.
 */
export function moodGuards(mood: Mood, getDevice: (id: string) => Device | undefined): MoodGuard[] {
  // what it sets cannot be told: a device nobody can name
  if (mood.devices === null) return [{ deviceId: '', name: null }];
  return Object.entries(mood.devices).flatMap(([deviceId, states]): MoodGuard[] => {
    const device = getDevice(deviceId);
    if (!device) return [{ deviceId, name: null }];
    const guarded = states.length === 0 || guardedKind(device) || states.some((state) => !knownState(device, state) || isGuarded(device, state));
    return guarded ? [{ deviceId, name: device.name }] : [];
  });
}
