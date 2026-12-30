import { applianceOf } from '../controls/appliance';
import { carOf } from '../controls/car';
import { chargerOf } from '../controls/charger';
import { climateOf } from '../controls/climate';
import { cookingOf } from '../controls/cooking';
import { coverOf } from '../controls/cover';
import { fanOf } from '../controls/fan';
import { number, words } from '../controls/find';
import { fridgeOf } from '../controls/fridge';
import { guardOf, guardValue } from '../controls/guard';
import { humidityOf } from '../controls/humidity';
import { mediaOf } from '../controls/media';
import { mowerOf } from '../controls/mower';
import { vacuumOf } from '../controls/vacuum';
import { tilesFor } from '../dashboard/classify';
import { isDeviceTile, type DeviceTileSpec, type FlowTileSpec } from '../dashboard/types';
import { toDevice, toSnapshot } from '../homey/map';
import type { Capability, CapabilityValue, Device, Flow } from '../homey/types';
import { createTranslate, type Translate } from '../i18n/index';
import { houseRaw } from '../mock/house';
import { dangerAlarms } from '../recognition/recognize';
import { tileView, type TileState } from '../ui/model/tile-view';
import type { ForKind, TemplateKind } from './types';

// What a template is shown with while somebody writes it: a device of an example house where they have none of the kind, and
// a device as if it were on, off or not reachable. Nothing here ever reaches a hub.

/** Something to draw a template with. */
export type Sample = { spec: DeviceTileSpec; device: Device } | { spec: FlowTileSpec; flow: Flow };

/** The device of the example house that shows most of its kind and can be off, where that is not the first one. */
const BEST: Readonly<Partial<Record<TemplateKind, string>>> = { light: 'living-reading', climate: 'bathroom-zone', fan: 'bedroom-fan', appliance: 'bathroom-washer' };

/** What nobody has in the example house. */
function besides(kind: ForKind, t: Translate): Device | null {
  const say = (nl: string, en: string): string => (t.language === 'nl' ? nl : en);
  const made = (name: string, deviceClass: string, caps: readonly Record<string, unknown>[]): Device => toDevice({
    id: `example-${kind}`, name, class: deviceClass, available: true, capabilities: caps.map(({ id }) => id), capabilitiesObj: Object.fromEntries(caps.map((cap) => [cap.id, { getable: true, setable: false, ...cap }])),
  });
  if (kind === 'tank') {
    return made(say('Regenton', 'Rain barrel'), 'sensor', [
      { id: 'tank_level', title: say('Niveau', 'Level'), type: 'number', units: '%', min: 0, max: 100, value: 64 },
      { id: 'measure_content_volume', title: say('Inhoud', 'Volume'), type: 'number', units: 'L', value: 128 },
      { id: 'tank_capacity', title: say('Grootte', 'Capacity'), type: 'number', units: 'L', value: 200 },
    ]);
  }
  return kind === 'button' ? made(say('Gong', 'Chime'), 'button', [{ id: 'button', title: say('Druk', 'Press'), type: 'boolean', getable: false, setable: true, value: null }]) : null;
}

/** An example of a kind of tile, with its names in the language of `t`; for any kind it is a lamp. Another copy each time. */
export function sampleFor(kind: ForKind, t: Translate): Sample {
  const { devices, flows } = toSnapshot(houseRaw(t.language));
  if (kind === 'flow') return { spec: { kind, id: 'example:flow', flowId: flows[0]!.id, flowKind: 'flow', size: 'single' }, flow: flows[0]! };
  const wanted = kind === 'any' ? 'light' : kind;
  const best = BEST[wanted];
  const made = besides(wanted, t);
  for (const device of made ? [made] : best ? [devices[best]!] : Object.values(devices)) {
    const spec = tilesFor(device).find((one) => one.kind === wanted);
    if (spec && isDeviceTile(spec)) return { spec, device };
  }
  throw new Error(`no example of a ${wanted}`);
}

/** How a device is shown while somebody looks at a template. */
export type PreviewState = 'on' | 'off' | 'unavailable';
type Values = Readonly<Record<string, CapabilityValue>>;

/** What it is does not depend on the language it is said in. */
const inAny = createTranslate('nl');
const stateOf = (spec: DeviceTileSpec, device: Device): TileState => tileView(spec, device, inAny).state;

/** These values of a device, of the ones that it has; of a list of words the first that it knows. */
function to(...pairs: readonly (readonly [cap: Capability | null | undefined, value: CapabilityValue | readonly string[]])[]): Values {
  return Object.fromEntries(pairs.flatMap(([cap, value]): [string, CapabilityValue][] => {
    if (!cap) return [];
    if (typeof value !== 'object' || value === null) return [[cap.id, value as CapabilityValue]];
    const known = cap.options.length === 0 ? value[0] : value.flatMap((word) => cap.options.find(({ id }) => id.toLowerCase() === word)?.id ?? [])[0];
    return known === undefined ? [] : [[cap.id, known]];
  }));
}

/** A mode in which it does something: the one it has, unless that is off. */
function awake(mode: Capability | null): readonly string[] {
  const now = words(mode).toLowerCase();
  return now !== '' && now !== 'off' ? [now] : ['heat', 'auto', 'cool', ...(mode?.options ?? []).map(({ id }) => id.toLowerCase()).filter((id) => id !== 'off')];
}
/** A level that is not nothing: the one it has, or all of it. */
const some = (cap: Capability | null | undefined): number => { const now = number(cap); return now !== null && now > (cap?.min ?? 0) ? now : cap?.max ?? 1; };
const least = (cap: Capability | null | undefined): number => cap?.min ?? 0;

/** From how far a room is off its target something is done about it, as anybody would say. */
const APART = 1.5;

/** The values with which a device may be on, or off: the first that work are the ones. */
function waysTo(on: boolean, spec: DeviceTileSpec, device: Device): readonly Values[] {
  const capOf = (id: string | null): Capability | null => (id === null ? null : device.capabilities[id] ?? null);
  switch (spec.kind) {
    case 'light': {
      const [onoff, dim] = [capOf(spec.onoffCapabilityId), capOf(spec.dimCapabilityId)];
      return [on ? to([onoff, true], [dim, some(dim)]) : onoff ? to([onoff, false]) : to([dim, least(dim)])];
    }
    case 'switch': return [to([capOf(spec.onoffCapabilityId), on])];
    case 'generic': { const cap = capOf(spec.capabilityId); return cap?.type === 'boolean' ? [to([cap, on])] : []; }
    case 'climate': {
      const found = climateOf(device);
      if (!found) return [];
      const { onoff, mode, target, measure } = found;
      const aim = number(target) ?? least(target);
      const wakes = [[onoff, true], [mode, awake(mode)], [target, aim]] as const;
      return on ? [to(...wakes), to(...wakes, [measure, aim - APART]), to(...wakes, [measure, aim + APART])] : [to([onoff, false]), to([mode, ['off']]), to([measure, aim])];
    }
    case 'cover': {
      const found = coverOf(device);
      if (!found) return [];
      const { set, state, closed } = found;
      // an awning is out where a curtain is closed
      return [to([set, set?.max ?? 1], [state, ['up']], [closed, false]), to([set, least(set)], [state, ['down']], [closed, true])];
    }
    case 'media': { const found = mediaOf(device); return [to([found?.onoff, on], [found?.playing, on])]; }
    case 'guard': {
      const found = guardOf(device);
      return found ? [to([found.cap, guardValue(found, found.kind === 'lock' ? (on ? 'unlocked' : 'locked') : found.kind === 'door' ? (on ? 'open' : 'closed') : on ? 'armed' : 'disarmed')])] : [];
    }
    case 'fan': {
      const found = fanOf(device);
      if (!found) return [];
      const { onoff, mode, speed } = found;
      return on ? [to([onoff, true], [mode, awake(mode)], [speed, some(speed)])] : [to([onoff, false]), to([mode, ['off']]), to([speed, least(speed)])];
    }
    case 'vacuum': { const found = vacuumOf(device); return [to([found?.state, [on ? 'cleaning' : 'docked']], [found?.docked, !on], [found?.onoff, on])]; }
    case 'mower': { const found = mowerOf(device); return [to([found?.state, [on ? 'mowing' : 'docked']], [found?.docked, !on], [found?.onoff, on])]; }
    case 'appliance': {
      const found = applianceOf(device);
      return [to([found?.operational, [on ? 'running' : 'stopped']], [found?.running, on], [found?.onoff, on], [found?.problem, false])];
    }
    case 'charger': {
      const found = chargerOf(device);
      return [to([found?.state, on ? ['plugged_in_charging'] : ['plugged_in', 'plugged_out']], [found?.charging ?? found?.onoff, on])];
    }
    case 'car': {
      const found = carOf(device);
      return on ? [to([found?.charging, ['plugged_in_charging']]), to([found?.lock, false])] : [to([found?.charging, ['plugged_out', 'plugged_in']], [found?.lock, true])];
    }
    case 'cooking': {
      const found = cookingOf(device);
      if (!found) return [];
      const { onoff, zones, operational } = found;
      return on ? [to([onoff, true]), to([zones[0], true]), to([operational, ['running']])] : [to([onoff, false], ...zones.map((zone) => [zone, false] as const), [operational, ['stopped']])];
    }
    case 'fridge': return [to([fridgeOf(device)?.door, on])];
    case 'humidity': return [to([humidityOf(device)?.onoff, on])];
    default: return [];
  }
}

/**
 * A device as if it were on, off or not reachable, for a look at a template; the device itself stays what it is. One that is
 * so already, or that knows no such state, is given back itself; one that is never off is then at rest, where it knows that.
 */
export function inState(device: Device, spec: DeviceTileSpec, state: PreviewState): Device {
  if (state === 'unavailable') return { ...device, available: false };
  const reachable = device.available ? device : { ...device, available: true };
  const now = stateOf(spec, reachable);
  if (now === state) return reachable;
  // an alarm would go over it
  const quiet = to(...dangerAlarms(device).map((cap) => [cap, false] as const));
  const ways = waysTo(state === 'on', spec, device).map((values): Device => ({
    ...reachable, capabilities: { ...device.capabilities, ...Object.fromEntries(Object.entries({ ...quiet, ...values }).map(([id, value]) => [id, { ...device.capabilities[id]!, value }])) },
  }));
  const exact = ways.find((one) => stateOf(spec, one) === state);
  return exact ?? (state === 'off' && now !== 'neutral' ? ways.find((one) => stateOf(spec, one) === 'neutral') : undefined) ?? reachable;
}
