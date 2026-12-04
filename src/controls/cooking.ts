import type { Capability, Device } from '../homey/types';
import { remainingMinutes, remainingOf } from './appliance';
import { find, number, words, yesNo } from './find';

/** An oven, a microwave or a cooktop: what it says of what it does. `onoff` is only the plain one; zones are the others. */
export interface Cooking {
  kind: 'oven' | 'cooktop';
  onoff: Capability | null; zones: Capability[]; mode: Capability | null; operational: Capability | null;
  target: Capability | null; measure: Capability | null; remaining: Capability | null; power: Capability | null; time: Capability | null;
}

export const COOKING_CLASSES: readonly string[] = ['oven', 'oven_and_microwave', 'microwave', 'cooktop'];
/** What heats food: switching any of it on is never done with one tap. */
export const HEATS_FOOD: readonly string[] = [...COOKING_CLASSES, 'kettle', 'grill', 'fryer', 'airfryer', 'multicooker'];

/** Switches of a cooktop of its own that are no zone. */
const NOT_A_ZONE = /light|lamp|lock|child|keylock/i;
/** From this many degrees below its target an oven is still heating up. */
const HEATING_UP = 10;

const caps = (device: Device): Capability[] => device.capabilityOrder.map((id) => device.capabilities[id]).filter((cap): cap is Capability => cap !== undefined);

export function cookingOf(device: Device): Cooking | null {
  if (!COOKING_CLASSES.includes(device.deviceClass)) return null;
  const switches = caps(device).filter((cap) => cap.baseId === 'onoff' && cap.type === 'boolean');
  const onoff = switches.find((cap) => cap.id === 'onoff') ?? null;
  // only a cooktop has zones; its own light or lock is none
  const zones = device.deviceClass === 'cooktop' ? switches.filter((cap) => cap.id !== 'onoff' && !NOT_A_ZONE.test(cap.id)) : [];
  const mode = find(device, 'oven_mode', { type: 'enum' }) ?? find(device, 'microwave_mode', { type: 'enum' }) ?? null;
  const operational = find(device, 'operational_state', { type: 'enum' }) ?? null;
  if (!onoff && zones.length === 0 && !mode && !operational) return null;
  return {
    kind: device.deviceClass === 'cooktop' ? 'cooktop' : 'oven', onoff, zones, mode, operational,
    target: find(device, 'target_temperature', { type: 'number' }) ?? null, measure: find(device, 'measure_temperature', { type: 'number' }) ?? null,
    remaining: remainingOf(device), power: find(device, 'measure_power', { type: 'number' }) ?? null, time: find(device, 'cooking_time', { type: 'number' }) ?? null,
  };
}

/** `heating`: on, and still well below its target. Null where it does not tell. */
export interface CookingState { on: boolean | null; zonesOn: number; heating: boolean; target: number | null; measure: number | null; minutesLeft: number | null; power: number | null }

export function cookingState(cooking: Cooking): CookingState {
  const zonesOn = cooking.zones.filter((cap) => cap.value === true).length;
  const plain = cooking.onoff?.getable ? yesNo(cooking.onoff) : null;
  const said = words(cooking.operational);
  const on = plain !== null ? plain || zonesOn > 0
    : cooking.zones.some((cap) => typeof cap.value === 'boolean') ? zonesOn > 0
      : said === 'running' ? true : said === 'stopped' ? false : null;
  const [target, measure] = [number(cooking.target), number(cooking.measure)];
  return {
    on, zonesOn, heating: on === true && target !== null && measure !== null && measure < target - HEATING_UP, target, measure,
    minutesLeft: on === true ? remainingMinutes(cooking.remaining) : null, power: number(cooking.power),
  };
}

export interface CookingCommand { capabilityId: string; value: boolean }

/** Switching on only by the plain switch: never all zones at once. Off is every switch that is on, or that does not say. */
export function cookingCommands(cooking: Cooking): { on: CookingCommand | null; off: CookingCommand[] } {
  const settable = [cooking.onoff, ...cooking.zones].filter((cap): cap is Capability => cap !== null && cap.setable);
  return {
    on: cooking.onoff?.setable && cooking.onoff.value !== true ? { capabilityId: cooking.onoff.id, value: true } : null,
    off: settable.filter((cap) => cap.value !== false).map((cap) => ({ capabilityId: cap.id, value: false })),
  };
}

export interface TargetSteps { step: number; min: number; max: number }

/** Where a temperature of food can go: only in the range the app gives, in steps a person feels. */
export function stepsOf(cap: Capability, smallest: number): TargetSteps | null {
  if (cap.min === null || cap.max === null || cap.max <= cap.min || !cap.setable) return null;
  return { step: Math.max(smallest, cap.step ?? smallest), min: cap.min, max: cap.max };
}

/** An oven in steps of at least 5 degrees. */
export const ovenStep = (cap: Capability): TargetSteps | null => stepsOf(cap, 5);
