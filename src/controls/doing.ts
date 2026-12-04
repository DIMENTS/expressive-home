import type { Device } from '../homey/types';
import { applianceOf, applianceState } from './appliance';
import { carOf, carState } from './car';
import { chargerOf, chargerState } from './charger';
import { cookingOf, cookingState } from './cooking';
import { fridgeOf, fridgeState } from './fridge';
import { mowerOf, mowerState } from './mower';
import { vacuumOf, vacuumState } from './vacuum';

/** White goods that run, a vacuum cleaner that cleans, a lawnmower that mows, an oven or a cooktop that is on. A plug does not say whether it runs. */
export function isBusy(device: Device): boolean {
  const appliance = applianceOf(device);
  if (appliance) return applianceState(appliance).stand === 'running';
  const cooking = cookingOf(device);
  if (cooking) return cookingState(cooking).on === true;
  const mower = mowerOf(device);
  if (mower) return mowerState(mower).stand === 'mowing';
  const vacuum = vacuumOf(device);
  const stand = vacuum ? vacuumState(vacuum).stand : null;
  return stand === 'cleaning' || stand === 'spot_cleaning';
}

/** A charge point or a car that charges. */
export function isCharging(device: Device): boolean {
  const charger = chargerOf(device);
  if (charger) return chargerState(charger).charging === true;
  const car = carOf(device);
  return car !== null && carState(car).charging === true;
}

/** Whether a car says it is unlocked. */
export const carUnlocked = (device: Device): boolean => { const car = carOf(device); return car !== null && carState(car).locked === false; };

/** Whether the door of a fridge or a freezer is open. */
export const fridgeOpen = (device: Device): boolean => { const fridge = fridgeOf(device); return fridge !== null && fridgeState(fridge).doorOpen === true; };
