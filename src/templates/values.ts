import { applianceOf } from '../controls/appliance';
import { carOf } from '../controls/car';
import { chargerOf } from '../controls/charger';
import { climateOf, targetRange, targetStep } from '../controls/climate';
import { cookingOf, ovenStep } from '../controls/cooking';
import { coverOf } from '../controls/cover';
import { isGuarded } from '../controls/danger';
import { fanOf } from '../controls/fan';
import { find, number } from '../controls/find';
import { fridgeOf, fridgeStep } from '../controls/fridge';
import { guardOf } from '../controls/guard';
import { humidityOf, humidityStep, percentOf } from '../controls/humidity';
import { mediaOf } from '../controls/media';
import { mowerOf } from '../controls/mower';
import { readsRealState, type RealState } from '../controls/real-state';
import { vacuumOf } from '../controls/vacuum';
import type { DeviceTileSpec, TileSpec } from '../dashboard/types';
import type { Capability, Device } from '../homey/types';
import { inPercent } from '../i18n/format';
import type { Condition, Parsed, UsedName, ValueNode } from '../value-text/parse';
import type { Slots } from '../value-text/types';
import type { BlockKind } from './types';

// Which value of a device a block is about when it does not say so, and which names say how the device really is. What is
// checked while somebody writes and what is drawn on a tile both ask here, so that nothing is left out without a word.

/** A tile with its device, and the devices its template was given. */
export interface OwnTile { spec: DeviceTileSpec; device: Device; slots: Slots }
export type ControlKind = Extract<BlockKind, 'slider' | 'dial' | 'toggle' | 'buttons'>;

export const capOf = (device: Device, id: string | null | undefined): Capability | null => (id != null && Object.hasOwn(device.capabilities, id) ? device.capabilities[id]! : null);
const capsOf = (device: Device): Capability[] => device.capabilityOrder.flatMap((id) => capOf(device, id) ?? []);
export const isNumber = (cap: Capability): boolean => cap.type === 'number' && cap.getable;

/** A name in two at its first dot: what it is of, and which value of that; null without one. */
export function split(name: string): { base: string; of: string | null } {
  const dot = name.indexOf('.');
  return dot === -1 ? { base: name, of: null } : { base: name.slice(0, dot), of: name.slice(dot + 1) };
}

/** What a tile says of itself, in the order it is offered. */
export const TILE_NAMES = ['value', 'state', 'level', 'name', 'room', 'active', 'alarm', 'warn', 'unavailable'] as const;
export type TileName = (typeof TILE_NAMES)[number];
export const isTileName = (name: string): name is TileName => (TILE_NAMES as readonly string[]).includes(name);

/**
 * Whether a name is of the tile: what that says of itself, or a value of its device. Such a name goes before a device that
 * was asked for with the same one, everywhere: a template cannot make the lock of a tile look like something else.
 */
export const isOfTile = (name: string, device: Device | null | undefined): boolean => isTileName(name) || (device != null && capOf(device, name) !== null);

/** The tiles that say in words that they are off or shut, also where their value is a number. */
export const SAY_OFF: readonly DeviceTileSpec['kind'][] = ['light', 'cover', 'fan'];

/** The tiles that can tell how far something is, as a percentage. */
export const WITH_LEVEL: readonly TileSpec['kind'][] = ['light', 'tank', 'cover', 'media', 'fan', 'vacuum', 'appliance', 'car', 'mower', 'humidity'];

/** Whether this device can tell how far it is, also when it does not do so now. */
export function tellsLevel(spec: DeviceTileSpec, device: Device): boolean {
  switch (spec.kind) {
    case 'light': return capOf(device, spec.dimCapabilityId) !== null;
    case 'tank': return capOf(device, spec.levelCapabilityId) !== null || (capOf(device, spec.volumeCapabilityId) !== null && capOf(device, spec.capacityCapabilityId) !== null);
    case 'cover': { const cover = coverOf(device); return Boolean(cover?.set ?? cover?.closed ?? cover?.state); }
    case 'media': return Boolean(mediaOf(device)?.volume);
    case 'fan': return Boolean(fanOf(device)?.speed);
    case 'vacuum': return Boolean(vacuumOf(device)?.battery);
    case 'appliance': return Boolean(applianceOf(device)?.progress);
    case 'car': return Boolean(carOf(device)?.battery);
    case 'mower': return Boolean(mowerOf(device)?.battery);
    case 'humidity': return Boolean(humidityOf(device)?.target);
    default: return false;
  }
}

/** Whether a name is of what the tile is about as a whole, as it is when a block does not say what it is about. */
export const isMain = (of: string | undefined): boolean => of === undefined || of === 'value' || of === 'level';

/** The value that `value` says; null for a tile that has only the words it says itself. */
export function mainOf(spec: DeviceTileSpec, device: Device): Capability | null {
  switch (spec.kind) {
    case 'light': return capOf(device, spec.dimCapabilityId);
    case 'sensor': case 'generic': return capOf(device, spec.capabilityId);
    case 'multi': return capOf(device, spec.capabilityIds[0]);
    case 'tank': return capOf(device, spec.levelCapabilityId ?? spec.volumeCapabilityId);
    case 'cover': return coverOf(device)?.set ?? null;
    case 'fan': return fanOf(device)?.speed ?? null;
    case 'car': return carOf(device)?.battery ?? null;
    default: return null;
  }
}

/** The number that a bar, a ring or a chart shows; null for a tile without one. */
export function numberOf(spec: DeviceTileSpec, device: Device): Capability | null {
  const first = (...caps: (Capability | null | undefined)[]): Capability | null => caps.find((cap) => cap && isNumber(cap)) ?? null;
  switch (spec.kind) {
    case 'switch': return first(capOf(device, spec.detailCapabilityId));
    case 'multi': return first(...spec.capabilityIds.map((id) => capOf(device, id)));
    case 'guard': return first(guardOf(device)?.cap);
    case 'climate': { const climate = climateOf(device); return first(climate?.measure, climate?.target); }
    case 'media': return first(mediaOf(device)?.volume);
    case 'vacuum': return first(vacuumOf(device)?.battery);
    case 'mower': return first(mowerOf(device)?.battery);
    case 'appliance': { const appliance = applianceOf(device); return first(appliance?.progress, appliance?.remaining, appliance?.power); }
    case 'charger': return first(chargerOf(device)?.power);
    case 'fridge': return first(...(fridgeOf(device)?.compartments ?? []).flatMap(({ measure, target }) => [measure, target]));
    case 'cooking': { const cooking = cookingOf(device); return first(cooking?.measure, cooking?.target, cooking?.power); }
    case 'humidity': { const humidity = humidityOf(device); return first(humidity?.measure, humidity?.target); }
    default: return first(mainOf(spec, device));
  }
}

/**
 * How far a number goes, as a condition counts it: what goes from 0 to 1 in percent. Null when nobody knows, for a power
 * or a temperature has no end of its own.
 */
export function spanOf(cap: Capability): { min: number; max: number } | null {
  if (inPercent(cap)) return { min: 0, max: 100 };
  if (cap.min !== null && cap.max !== null && cap.max > cap.min) return { min: cap.min, max: cap.max };
  return cap.units?.trim() === '%' ? { min: 0, max: 100 } : null;
}

const typed = (raw: string | undefined): number | null => (raw === undefined ? null : Number(raw.trim().replace(',', '.').replace('−', '-')));
/** What a bar or a ring goes between: as it was written, or else as far as its number goes; null as long as it has no end. */
export function endsOf(own: Readonly<Record<string, string>>, span: { min: number; max: number } | null): { min: number; max: number } | null {
  const max = typed(own.max) ?? span?.max;
  // what was only given an end begins at nothing
  const min = typed(own.min) ?? span?.min ?? 0;
  return max !== undefined && max > min ? { min, max } : null;
}

/** What goes from nothing to all of it, also when its app does not say so. */
const PARTS: readonly string[] = ['dim', 'volume_set', 'fan_speed', 'windowcoverings_set', 'windowcoverings_tilt_set'];
export interface SetRange { min: number; max: number; step: number | null }

/** Where a number can be set to, in the steps its own tile and window set it in; null when nobody knows how far it goes. */
export function setRangeOf(device: Device, cap: Capability): SetRange | null {
  if (climateOf(device)?.target.id === cap.id) return { ...targetRange(cap), step: targetStep(cap) };
  if (cookingOf(device)?.target?.id === cap.id) return ovenStep(cap);
  if (fridgeOf(device)?.compartments.some(({ target }) => target?.id === cap.id)) return fridgeStep(cap);
  const humidity = humidityOf(device);
  if (humidity?.target?.id === cap.id) {
    const whole = 100 / percentOf({ ...cap, value: 1 })!;
    return { min: cap.min ?? 0, max: cap.max ?? whole, step: (humidityStep(humidity) * whole) / 100 };
  }
  if (PARTS.includes(cap.baseId)) return { min: cap.min ?? 0, max: cap.max ?? 1, step: cap.step };
  return cap.min !== null && cap.max !== null && cap.max > cap.min ? { min: cap.min, max: cap.max, step: cap.step } : null;
}

const isYesNo = (cap: Capability): boolean => cap.type === 'boolean';
/** What is only pressed: it is never on or off. */
export const isPress = (cap: Capability): boolean => isYesNo(cap) && (cap.baseId === 'button' || (!cap.getable && cap.baseId !== 'onoff'));
/** How bright a lamp is that has no value for on and off: with that it is switched, as on its own tile. */
export const isOnlyDim = (spec: DeviceTileSpec, cap: Capability): boolean => spec.kind === 'light' && spec.onoffCapabilityId === null && cap.id === spec.dimCapabilityId;
/** Whether a control can work on a value like this, whether or not it can be set. */
export const goesWith = (kind: ControlKind, cap: Capability, spec: DeviceTileSpec): boolean =>
  (kind === 'toggle' ? (isYesNo(cap) && !isPress(cap)) || isOnlyDim(spec, cap) : kind === 'buttons' ? isYesNo(cap) || cap.type === 'enum' || cap.options.length > 0 : cap.type === 'number');

/** What a control turns, switches or chooses when it does not say what; it may be one that can only be read. */
export function controlledOf(kind: ControlKind, spec: DeviceTileSpec, device: Device): Capability | null {
  const own = mainOf(spec, device);
  if (own?.setable && goesWith(kind, own, spec)) return own;
  if (kind === 'toggle') {
    if (spec.kind === 'light') return capOf(device, spec.onoffCapabilityId ?? spec.dimCapabilityId);
    if (spec.kind === 'switch') return capOf(device, spec.onoffCapabilityId);
    return find(device, 'onoff', { setable: true, type: 'boolean' }) ?? chargerOf(device)?.charging ?? null;
  }
  if (kind === 'buttons') {
    switch (spec.kind) {
      case 'guard': return guardOf(device)?.cap ?? null;
      case 'car': return carOf(device)?.lock ?? null;
      case 'climate': return climateOf(device)?.mode ?? null;
      case 'cover': return coverOf(device)?.state ?? null;
      case 'fan': return fanOf(device)?.mode ?? null;
      case 'mower': return mowerOf(device)?.state ?? null;
      case 'charger': return chargerOf(device)?.charging ?? null;
      default: return capsOf(device).find((cap) => cap.setable && cap.type === 'enum') ?? null;
    }
  }
  switch (spec.kind) {
    case 'climate': return climateOf(device)?.target ?? null;
    case 'media': return mediaOf(device)?.volume ?? null;
    case 'humidity': return humidityOf(device)?.target ?? null;
    case 'fridge': return fridgeOf(device)?.compartments.find(({ target }) => target?.setable)?.target ?? null;
    case 'cooking': return cookingOf(device)?.target ?? null;
    case 'charger': return chargerOf(device)?.target ?? null;
    default: return numberOf(spec, device);
  }
}

/** The values of a device that a block can be about. */
export const valuesFor = (device: Device, fits: (cap: Capability) => boolean): string[] => capsOf(device).filter(fits).map(({ id }) => id);
/** Whether the dashboard asks first before this is set, which only buttons do. */
export const asksFirst = (kind: ControlKind, device: Device, cap: Capability): boolean => kind !== 'buttons' && isGuarded(device, cap.id);
/** Whether it is a number of which nobody knows how far it goes: that has no place on a slider. */
export const isEndless = (device: Device, cap: Capability): boolean => cap.type === 'number' && setRangeOf(device, cap) === null;
/** The values of a device that a control can set. */
export const settableFor = (kind: ControlKind, spec: DeviceTileSpec, device: Device): string[] =>
  valuesFor(device, (cap) => cap.setable && goesWith(kind, cap, spec) && !asksFirst(kind, device, cap) && !isEndless(device, cap));

/**
 * Whether a name says how the device of the tile really is, where the dashboard says that itself. The charge of a car and
 * the power of a charger do not, and neither does what another device says.
 */
export function saysRealState(name: string, real: RealState, { spec, device, slots }: OwnTile): boolean {
  const { base, of } = split(name);
  const given = !isOfTile(name, device) && Object.hasOwn(slots, base) ? slots[base]! : null;
  if (given && given.deviceId !== device.id) return false;
  // the tile itself can be one of the devices it was given
  const own = given ? of ?? given.capabilityId ?? 'value' : name;
  switch (own) {
    case 'state': case 'active': case 'alarm': return true;
    // of a car it is how full it is, and only its lock is said
    case 'level': return spec.kind !== 'car';
    case 'value': {
      const main = mainOf(spec, device);
      if (main === null || SAY_OFF.includes(spec.kind) || readsRealState(real, main.id)) return true;
      // a device that is asked for says its state where it cannot tell that value; the tile itself then has a dash
      return given !== null && number(main) === null;
    }
    default: return readsRealState(real, own);
  }
}

/** The names that a condition asks for by themselves: whether they are there, are on or are not nothing. */
const askedIn = (condition: Condition): string[] => {
  switch (condition.op) {
    case 'is': return [condition.name];
    case 'not': return askedIn(condition.of);
    case 'and': case 'or': return condition.of.flatMap(askedIn);
    default: return [];
  }
};
export const askedBy = (nodes: readonly ValueNode[]): string[] =>
  nodes.flatMap((node) => (node.type === 'choice' ? node.branches.flatMap(({ when, then }) => [...(when ? askedIn(when) : []), ...askedBy(then)]) : []));

/**
 * What a text cannot do without: every name in it but those it asks for by itself, for such a text says something else
 * where there is no such value: "{if measure_power}{measure_power}{end}".
 */
export function neededIn(parsed: Parsed & { ok: true }): UsedName[] {
  const asked = new Set(askedBy(parsed.nodes));
  return parsed.names.filter(({ name }) => !asked.has(name));
}
