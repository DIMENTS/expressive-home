import type { Capability, Device } from '../homey/types';
import { stepsOf, type TargetSteps } from './cooking';
import { find, number, yesNo } from './find';

/** One part of a fridge: the target and the measurement that share a suffix. */
export interface Compartment { key: string; kind: 'fridge' | 'freezer' | null; title: string; measure: Capability | null; target: Capability | null }
export interface Fridge { compartments: Compartment[]; door: Capability | null; onoff: Capability | null }

export const FRIDGE_CLASSES: readonly string[] = ['fridge', 'freezer', 'fridge_and_freezer'];

const caps = (device: Device): Capability[] => device.capabilityOrder.map((id) => device.capabilities[id]).filter((cap): cap is Capability => cap !== undefined);
const suffixOf = (cap: Capability): string => (cap.id === cap.baseId ? '' : cap.id.slice(cap.baseId.length + 1));

function kindOf(suffix: string, deviceClass: string): Compartment['kind'] {
  if (/freez|vries/i.test(suffix)) return 'freezer';
  if (/fridge|koel/i.test(suffix)) return 'fridge';
  if (suffix !== '') return null;
  return deviceClass === 'freezer' ? 'freezer' : 'fridge';
}

export function fridgeOf(device: Device): Fridge | null {
  if (!FRIDGE_CLASSES.includes(device.deviceClass)) return null;
  const temperatures = caps(device).filter((cap) => (cap.baseId === 'measure_temperature' || cap.baseId === 'target_temperature') && cap.type === 'number');
  const keys = [...new Set(temperatures.map(suffixOf))];
  if (keys.length === 0) return null;
  const compartments = keys.map((key): Compartment => {
    const measure = temperatures.find((cap) => cap.baseId === 'measure_temperature' && suffixOf(cap) === key) ?? null;
    const target = temperatures.find((cap) => cap.baseId === 'target_temperature' && suffixOf(cap) === key) ?? null;
    return { key, kind: kindOf(key, device.deviceClass), title: (target ?? measure)!.title, measure, target };
  });
  // the fridge first, then the freezer, then what the app has besides
  const order = (c: Compartment): number => (c.kind === 'fridge' ? 0 : c.kind === 'freezer' ? 1 : 2);
  compartments.sort((a, b) => order(a) - order(b));
  return {
    compartments,
    door: find(device, 'alarm_contact', { type: 'boolean' }) ?? find(device, 'alarm_door_fault', { type: 'boolean' }) ?? null,
    onoff: find(device, 'onoff', { type: 'boolean' }) ?? null,
  };
}

export interface FridgeState { compartments: { kind: Compartment['kind']; title: string; measure: number | null; target: number | null }[]; doorOpen: boolean | null }

export function fridgeState(fridge: Fridge): FridgeState {
  return {
    compartments: fridge.compartments.map(({ kind, title, measure, target }) => ({ kind, title, measure: number(measure), target: number(target) })),
    doorOpen: yesNo(fridge.door),
  };
}

/** A fridge in steps of at least 1 degree, only in the range the app gives. */
export const fridgeStep = (cap: Capability): TargetSteps | null => stepsOf(cap, 1);
