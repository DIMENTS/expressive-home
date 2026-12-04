import type { Capability, Device } from '../homey/types';
import { find, number, yesNo } from './find';

/** A humidifier or a dehumidifier. */
export interface Humidity { target: Capability | null; measure: Capability | null; onoff: Capability | null; direction: 'dry' | 'wet' | null; problems: Capability[] }

export const HUMIDITY_CLASSES: readonly string[] = ['humidifier', 'dehumidifier'];
/** What the tank of one can say, the most pressing first. */
export const TANK_PROBLEMS: readonly string[] = ['alarm_tank_empty', 'alarm_tank_missing', 'alarm_tank_open'];
/** From this many points away from its target it is working on it. */
const MARGIN = 2;
/** The smallest step a person feels, in points. */
const STEP = 5;
/** What Homey counts in when an app says nothing: a target from 0 to 1, a measurement from 0 to 100. */
const DEFAULT_MAX: Record<string, number> = { target_humidity: 1, measure_humidity: 100 };

/** Whether this device is one; that it is no climate is for the order of recognition to say. */
export function humidityOf(device: Device): Humidity | null {
  const target = find(device, 'target_humidity', { type: 'number' }) ?? null;
  const onoff = find(device, 'onoff', { setable: true, type: 'boolean' }) ?? null;
  const ofClass = HUMIDITY_CLASSES.includes(device.deviceClass);
  if (!(ofClass && (onoff || target)) && !target?.setable) return null;
  return {
    target, onoff, measure: find(device, 'measure_humidity', { type: 'number' }) ?? null,
    direction: device.deviceClass === 'dehumidifier' ? 'dry' : device.deviceClass === 'humidifier' ? 'wet' : null,
    problems: TANK_PROBLEMS.flatMap((baseId) => { const cap = find(device, baseId, { type: 'boolean' }); return cap ? [cap] : []; }),
  };
}

/** How many of the app's units make a percent: an app that counts to 1 counts in hundredths, one that allows more in percents. */
const perPercent = (cap: Capability): number => ((cap.max ?? DEFAULT_MAX[cap.baseId] ?? 100) <= 1 ? 0.01 : 1);

/** A humidity as a percentage, however its own capability counts. */
export function percentOf(cap: Capability | null): number | null {
  const value = number(cap);
  if (cap === null || value === null) return null;
  return Math.round(Math.min(100, Math.max(0, value / perPercent(cap))) * 10) / 10;
}

/** `working`: drying or wetting, when it is on and far enough from its target. */
export interface HumidityState { on: boolean | null; measure: number | null; target: number | null; working: 'dry' | 'wet' | null; problem: Capability | null }

export function humidityState(humidity: Humidity): HumidityState {
  const on = humidity.onoff?.getable ? yesNo(humidity.onoff) : null;
  const [measure, target] = [percentOf(humidity.measure), percentOf(humidity.target)];
  let working: HumidityState['working'] = null;
  if (on !== false && measure !== null && target !== null) {
    const dries = measure > target + MARGIN;
    const wets = measure < target - MARGIN;
    working = humidity.direction === 'dry' ? (dries ? 'dry' : null) : humidity.direction === 'wet' ? (wets ? 'wet' : null) : dries ? 'dry' : wets ? 'wet' : null;
  }
  return { on, measure, target, working, problem: humidity.problems.find((cap) => cap.value === true) ?? null };
}

/** The step of the target in points: 5, or that of the app when it is larger. */
export function humidityStep(humidity: Humidity): number {
  const cap = humidity.target;
  return cap?.step ? Math.max(STEP, Math.round(cap.step / perPercent(cap))) : STEP;
}

/** A percentage as the app counts it, within the range it allows. */
export function humidityValue(cap: Capability, percent: number): number {
  const per = perPercent(cap);
  const value = Number((Math.min(100, Math.max(0, percent)) * per).toFixed(per < 1 ? 2 : 0));
  return Math.min(cap.max ?? 100 * per, Math.max(cap.min ?? 0, value));
}
