import type { Capability, Device } from '../homey/types';
import { find, number, words, yesNo } from './find';

export interface Mower {
  state: Capability | null; onoff: Capability | null; docked: Capability | null; battery: Capability | null;
  /** What it says is wrong with it, the most pressing first. */
  problems: Capability[];
}

export const MOWER_CLASSES: readonly string[] = ['lawnmower'];
/** What a lawnmower can say is wrong, the most pressing first. */
export const MOWER_PROBLEMS: readonly string[] = ['alarm_stuck', 'alarm_lost', 'alarm_problem'];
const STANDS = ['mowing', 'docked', 'paused', 'error'] as const;
export type MowerStand = (typeof STANDS)[number];

export function mowerOf(device: Device): Mower | null {
  const state = find(device, 'mower_state', { type: 'enum' }) ?? null;
  if (!MOWER_CLASSES.includes(device.deviceClass) && !state) return null;
  return {
    state, onoff: find(device, 'onoff', { setable: true, type: 'boolean' }) ?? null, docked: find(device, 'docked', { type: 'boolean' }) ?? null,
    battery: find(device, 'measure_battery', { type: 'number' }) ?? null,
    problems: MOWER_PROBLEMS.flatMap((baseId) => { const cap = find(device, baseId, { type: 'boolean' }); return cap ? [cap] : []; }),
  };
}

/** `battery`: 0 to 100; `problem`: what is wrong now, if anything. */
export interface MowerState { stand: MowerStand | null; battery: number | null; problem: Capability | null }

export function mowerState(mower: Mower): MowerState {
  const said = words(mower.state);
  const known = (STANDS as readonly string[]).includes(said) ? said as MowerStand : null;
  const docked = yesNo(mower.docked);
  const on = mower.onoff?.getable ? yesNo(mower.onoff) : null;
  const stand = known ?? (docked === true ? 'docked' : on === true ? 'mowing' : on === false ? 'paused' : null);
  const level = number(mower.battery);
  return { stand, battery: level === null ? null : Math.round(Math.min(100, Math.max(0, level))), problem: mower.problems.find((cap) => cap.value === true) ?? null };
}

export interface MowerCommand { capabilityId: string; value: string | boolean }

/** Start, pause and home: by its state where it can be told so, else start and pause by onoff. */
export function mowerCommands({ state, onoff }: Mower): { go: MowerCommand | null; pause: MowerCommand | null; home: MowerCommand | null } {
  const knows = (id: string): boolean => state !== null && state.setable && (state.options.length === 0 || state.options.some((option) => option.id === id));
  const to = (id: string): MowerCommand | null => (knows(id) ? { capabilityId: state!.id, value: id } : null);
  const turn = (value: boolean): MowerCommand | null => (onoff ? { capabilityId: onoff.id, value } : null);
  // a state that is there but cannot be set is how it is told: its own buttons start it
  const byState = state !== null && state.setable;
  return { go: to('mowing') ?? (byState || state === null ? turn(true) : null), pause: to('paused') ?? (byState || state === null ? turn(false) : null), home: to('docked') };
}
