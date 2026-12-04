import type { Capability, Device } from '../homey/types';
import { find, fraction, words, yesNo } from './find';

/** A fan, an air purifier or a range hood, with what it can be told beside on and off. */
export interface Fan { onoff: Capability | null; speed: Capability | null; oscillating: Capability | null; mode: Capability | null; light: Capability | null; filters: Capability[] }

export const FAN_CLASSES: readonly string[] = ['fan', 'airpurifier', 'hood'];
/** How full the filters of a hood or purifier are. */
const FILTERS: readonly string[] = ['level_carbon_filter', 'level_hepa_filter'];
const FILTER_DUE: readonly string[] = ['warning', 'critical'];

const caps = (device: Device): Capability[] => device.capabilityOrder.map((id) => device.capabilities[id]).filter((cap): cap is Capability => cap !== undefined);

/** A fan that can do more than on and off; one that cannot stays a switch. Older apps use dim for the speed. */
export function fanOf(device: Device): Fan | null {
  if (!FAN_CLASSES.includes(device.deviceClass)) return null;
  const speed = find(device, 'fan_speed', { setable: true, type: 'number' }) ?? find(device, 'dim', { setable: true, type: 'number' }) ?? null;
  const oscillating = find(device, 'oscillating', { setable: true, type: 'boolean' }) ?? null;
  const mode = find(device, 'fan_mode', { setable: true, type: 'enum' }) ?? null;
  // the light of a hood or a ceiling fan is a switch of its own with "light" in its name
  const light = caps(device).find((cap) => cap.baseId === 'onoff' && cap.id !== 'onoff' && cap.setable && cap.type === 'boolean' && /light/i.test(cap.id)) ?? null;
  if (!speed && !oscillating && !mode && !light) return null;
  return { onoff: find(device, 'onoff', { setable: true, type: 'boolean' }) ?? null, speed, oscillating, mode, light, filters: caps(device).filter((cap) => FILTERS.includes(cap.baseId)) };
}

/** `speed`: 0 to 1 in the range of the app; null where it does not tell. `filterDue`: a filter wants to be changed. */
export interface FanState { on: boolean | null; speed: number | null; oscillating: boolean | null; mode: string | null; light: boolean | null; filterDue: boolean }

export function fanState(fan: Fan): FanState {
  const mode = words(fan.mode) || null;
  const speed = fraction(fan.speed);
  const power = fan.onoff?.getable ? yesNo(fan.onoff) : null;
  // without a switch of its own it is on while it turns, and off in the mode off
  const on = power ?? (mode === 'off' ? false : mode !== null ? true : speed === null ? null : speed > 0);
  return {
    on, speed: speed === null ? null : Math.round(speed * 1000) / 1000, oscillating: fan.oscillating?.getable ? yesNo(fan.oscillating) : null, mode,
    light: fan.light?.getable ? yesNo(fan.light) : null, filterDue: fan.filters.some((cap) => FILTER_DUE.includes(words(cap))),
  };
}
