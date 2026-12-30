import { cameraOf } from '../controls/camera';
import { climateOf, climateState } from '../controls/climate';
import { fanOf } from '../controls/fan';
import { fridgeOf, fridgeState } from '../controls/fridge';
import { humidityOf, humidityState } from '../controls/humidity';
import { mediaOf, mediaState } from '../controls/media';
import { realStateOf, statusOf } from '../controls/real-state';
import { tilesFor } from '../dashboard/classify';
import { NO_ROOM, type CapRef, type DeviceTileSpec } from '../dashboard/types';
import type { Capability, Device, HomeySnapshot } from '../homey/types';
import { atMost, dayWithin, greetingKey, timeText, type Formatted } from '../i18n/format';
import type { Translate } from '../i18n/index';
import { dangerAlarms, findCapability, isHomeBattery, isMinor } from '../recognition/recognize';
import { roomIdOf } from '../rooms/zones';
import { netOf } from '../ui/model/hero-view';
import { tileView, type TileView } from '../ui/model/tile-view';
import { isTrue } from './evaluate';
import type { Parsed, ValueNode } from './parse';
import { slotNameProblem, type Slots, type ValuePlace } from './types';

/**
 * What a name in a text stands for. A `number` is in the unit of the hub, with how the dashboard writes it next to it,
 * and in `said` the words that stand there instead for as long as nobody asks for the number: "Closed" and not "0%".
 * `is` says whether the name alone counts as true in a condition, when that does not follow from the value; null when that is not known.
 * Words are those of the app in the language of this screen, unless `anyLanguage` says that they are the same on every one;
 * `by` are the names of what is behind words of the app, which say the same everywhere.
 */
export type ScopeValue =
  | { kind: 'cap'; cap: Capability; is?: boolean | null }
  | { kind: 'number'; value: number; shown: Formatted; said?: string; since?: string | null; is?: boolean | null; by?: readonly string[] }
  | { kind: 'words'; text: string; since?: string | null; is?: boolean | null; anyLanguage?: true; by?: readonly string[] }
  | { kind: 'truth'; value: boolean }
  /** There is nothing to show, so not a dash either. */
  | { kind: 'empty' }
  /** It exists but is not known now: a dash. */
  | { kind: 'unknown'; is?: boolean | null }
  /** There is no such name here: a dash, and a remark while editing. */
  | { kind: 'missing' };

/** What stands for a device: it says by itself whether it counts as true. */
type OfDevice = Extract<ScopeValue, { kind: 'cap' | 'number' | 'words' | 'unknown' }>;

/** A name that can stand in a text here, with what it is in a few words. */
export interface ScopeName { name: string; about: string; group: 'time' | 'house' | 'section' | 'hero' | 'slot' | 'tile'; onlyIf?: true }

/** What a text can know where it stands. `noDevices`: it is about one device, so no other can be chosen for a name in it. */
export interface ValueScope { t: Translate; now: Date; noDevices?: true; read(name: string): ScopeValue; names(): ScopeName[] }

/** What the title of a section counts: its tiles that are on, all of them, and those with an alarm. */
export interface SectionCounts { on: number; count: number; alarm: number }

/** What there is to know where a text stands, now. */
export interface ScopeFacts {
  place: ValuePlace; slots: Slots | undefined; now: Date; t: Translate;
  snapshot: HomeySnapshot | null; getDevice(id: string): Device | undefined;
  /** Where the solar power and the consumption of the house stand; null when it does not measure both. */
  net: { solar: CapRef; consumption: CapRef } | null;
  /** Only in the title of a section. */
  counts?: SectionCounts;
  /** Only with the big number: that number, and the line that stands under it by itself. */
  value?: ScopeValue; line?: ScopeValue;
  /** Shows the text as if the device with this name cannot be reached. */
  away?: string;
}

const EMPTY: ScopeValue = { kind: 'empty' };
const UNKNOWN: ScopeValue = { kind: 'unknown' };
const MISSING: ScopeValue = { kind: 'missing' };
/** A device that is not there now: nothing is known of it but that. */
const AWAY: OfDevice = { kind: 'unknown', is: false };

const words = (text: string): ScopeValue => ({ kind: 'words', text });
const sameWords = (text: string): ScopeValue => ({ kind: 'words', text, anyLanguage: true });
const amount = (value: number, t: Translate): ScopeValue => ({ kind: 'number', value, shown: { text: atMost(value, 3, t), unit: '' } });

type FixedName = 'greeting' | 'on' | 'count' | 'alarm' | 'value' | 'line' | 'time' | 'date' | 'day' | 'net' | 'hour' | 'minute' | 'weekday';
interface Fixed {
  name: FixedName; group: ScopeName['group']; read(facts: ScopeFacts): ScopeValue;
  /** Where it is known; absent is everywhere. */
  at?: readonly ValuePlace[];
  /** It changes with the clock alone. */
  clock?: true;
  onlyIf?: true;
}
const counted = (name: keyof SectionCounts): Fixed => ({ name, group: 'section', at: ['title'], read: ({ counts, t }) => (counts ? amount(counts[name], t) : UNKNOWN) });

/** What a text knows besides its devices, in the order it is offered. */
const FIXED: readonly Fixed[] = [
  { name: 'greeting', group: 'house', at: ['greeting'], clock: true, read: ({ now, t }) => words(t(greetingKey(now))) },
  counted('on'), counted('count'), counted('alarm'),
  { name: 'value', group: 'hero', at: ['heroName', 'heroLine'], read: ({ value }) => value ?? UNKNOWN },
  { name: 'line', group: 'hero', at: ['heroName', 'heroLine'], read: ({ line }) => line ?? EMPTY },
  { name: 'time', group: 'time', clock: true, read: ({ now, t }) => sameWords(timeText(now, t)) },
  { name: 'date', group: 'time', clock: true, read: ({ now, t }) => words(dayWithin(now, t)) },
  { name: 'day', group: 'time', clock: true, read: ({ now, t }) => ({ kind: 'words', text: new Intl.DateTimeFormat(t.locale, { weekday: 'long' }).format(now), by: ['weekday'] }) },
  { name: 'net', group: 'house', at: ['greeting', 'title', 'heroName', 'heroLine', 'note'], read: ({ net, getDevice, slots, away, t }) => {
    // what the panels or the meter said last is not known any more once they cannot be reached
    const asAway = away === undefined ? undefined : slots?.[away]?.deviceId;
    const reached = (id: string): Device | undefined => { const device = getDevice(id); return device?.available && id !== asAway ? device : undefined; };
    const found = netOf(net, (ref) => reached(ref.deviceId)?.capabilities[ref.capabilityId], t);
    return found ? { kind: 'number', ...found } : UNKNOWN;
  } },
  { name: 'hour', group: 'time', clock: true, onlyIf: true, read: ({ now, t }) => amount(now.getHours(), t) },
  { name: 'minute', group: 'time', clock: true, onlyIf: true, read: ({ now, t }) => amount(now.getMinutes(), t) },
  { name: 'weekday', group: 'time', clock: true, onlyIf: true, read: ({ now, t }) => amount(now.getDay() || 7, t) },
];

const capOf = (device: Device, id: string | null | undefined): Capability | undefined => (id != null && Object.hasOwn(device.capabilities, id) ? device.capabilities[id] : undefined);
const readableOf = (device: Device): Capability[] => device.capabilityOrder.flatMap((id) => capOf(device, id) ?? []).filter((cap) => cap.getable);
/** The tile a device gets by itself. */
const tileOf = (device: Device): DeviceTileSpec => tilesFor(device)[0] as DeviceTileSpec;

/** The values that make up what a tile says of its device. */
function saidBy(spec: DeviceTileSpec, device: Device): (Capability | undefined)[] {
  switch (spec.kind) {
    case 'light': return [capOf(device, spec.onoffCapabilityId), capOf(device, spec.dimCapabilityId)];
    case 'switch': return [capOf(device, spec.onoffCapabilityId)];
    case 'tank': return [capOf(device, spec.levelCapabilityId), capOf(device, spec.volumeCapabilityId)];
    case 'sensor': case 'generic': case 'button': return [capOf(device, spec.capabilityId)];
    case 'multi': return [statusOf(device)];
    default: {
      const real = capOf(device, realStateOf(spec, device)?.capabilityId);
      if (real) return [real];
      const values = readableOf(device).filter((cap) => !isMinor(cap.baseId));
      const states = values.filter((cap) => cap.type !== 'number');
      return states.length > 0 ? states : values;
    }
  }
}

/** The values behind the words on a tile: what the hub has no number for. */
const byOf = (spec: DeviceTileSpec, device: Device): string[] => saidBy(spec, device).flatMap((cap) => (cap?.getable && cap.type !== 'number' ? [cap.id] : []));

/** When what a tile says last changed. */
const sinceOf = (spec: DeviceTileSpec, device: Device): string | null => saidBy(spec, device).flatMap((cap) => cap?.lastUpdated ?? []).sort().at(-1) ?? null;

/**
 * The tiles whose level is what their device is about: always, or only while it is on or open. The level of any other
 * is something besides: a volume, a battery, how far a program is.
 */
const LEVEL: Partial<Record<DeviceTileSpec['kind'], 'always' | 'on'>> = { tank: 'always', car: 'always', light: 'on', cover: 'on', fan: 'on' };

/** Whether a device has a level at all, also while it is off and does not say which. */
const hasLevel = (spec: DeviceTileSpec, device: Device, { level }: TileView): boolean =>
  level !== null || spec.kind === 'light' || (spec.kind === 'fan' && fanOf(device)?.speed != null);

/** What a tile says of its device by itself: an alarm that it raises takes over its state, and not what it is doing. */
function calmed(view: TileView, spec: DeviceTileSpec, device: Device, t: Translate): TileView {
  if (view.state !== 'danger') return view;
  const silent = Object.fromEntries(dangerAlarms(device).map((cap) => [cap.id, { ...cap, value: false }]));
  return tileView(spec, { ...device, capabilities: { ...device.capabilities, ...silent } }, t);
}

/**
 * Whether the state of a device is a yes: on, open, busy or not nothing. Null when that is not known, so that a text says
 * neither that it is open nor that it is shut. The words on a tile do not tell: "No smoke" is a no too.
 */
function isYes(spec: DeviceTileSpec, device: Device, { state, stateText, level }: TileView): boolean | null {
  const saysYes = (cap: Capability | null | undefined): boolean | null => (cap ? isTrue({ kind: 'cap', cap }) : null);
  switch (spec.kind) {
    case 'light': return saysYes(capOf(device, spec.onoffCapabilityId ?? spec.dimCapabilityId));
    case 'switch': return saysYes(capOf(device, spec.onoffCapabilityId));
    case 'sensor': case 'generic': case 'button': return saysYes(capOf(device, spec.capabilityId));
    case 'multi': {
      const status = statusOf(device);
      return saysYes(status?.value ? status : capOf(device, spec.capabilityIds[0]));
    }
    case 'tank': return level === null ? null : level !== 0;
    case 'camera': return saysYes(cameraOf(device)?.motion);
    case 'climate': {
      const { off } = climateState(climateOf(device)!);
      return off === null ? null : !off;
    }
    case 'media': {
      const media = mediaOf(device)!;
      return media.playing?.value === false ? false : mediaState(media).on;
    }
    case 'fridge': {
      // it is always on, so what there is to say is that its door is open
      const fridge = fridgeOf(device)!;
      return fridge.door ? fridgeState(fridge).doorOpen : stateText === '' ? null : true;
    }
    case 'humidity': {
      const { on, working } = humidityState(humidityOf(device)!);
      return on ?? (working === null ? null : true);
    }
    default: return state === 'on' ? true : state === 'off' ? false : null;
  }
}

/**
 * The main value of a device, or the one that was chosen: the charge of a home battery, the value or the first of the
 * values on its tile, its level as a percentage, or else what its tile says. What is off or closed says so in words, and
 * counts as nothing. True in a condition for as long as the device can be reached, whatever the value is.
 */
export function slotMain(device: Device, capabilityId: string | undefined, t: Translate): OfDevice {
  if (!device.available) return AWAY;
  const value = (id: string): OfDevice => {
    const cap = capOf(device, id);
    return cap ? { kind: 'cap', cap, is: true } : { kind: 'unknown', is: true };
  };
  if (capabilityId !== undefined) return value(capabilityId);
  const charge = isHomeBattery(device) ? findCapability(device, 'battery.soc') : undefined;
  if (charge) return value(charge.id);
  const spec = tileOf(device);
  if (spec.kind === 'sensor' || (spec.kind === 'generic' && spec.capabilityId !== null)) return value(spec.capabilityId!);
  if (spec.kind === 'multi') return value(spec.capabilityIds[0]!);

  const said = tileView(spec, device, t);
  const { stateText } = said;
  const view = calmed(said, spec, device, t);
  const on = isYes(spec, device, view);
  const since = sinceOf(spec, device);
  const when = LEVEL[spec.kind];
  const by = byOf(spec, device);
  const level = (value: number): OfDevice & { kind: 'number' } => ({ kind: 'number', value, shown: { text: String(value), unit: '%' }, since, is: true, ...(when === 'on' ? { by } : {}) });
  if (view.level !== null && (when === 'always' || (when === 'on' && on === true))) return level(view.level);
  if (when === 'on' && on === false && hasLevel(spec, device, view)) return { ...level(0), said: stateText };
  return stateText ? { kind: 'words', text: stateText, since, is: true, by } : { kind: 'unknown', is: true };
}

/** What a tile says of its device in words; one without words says its main value. */
function stateOf(device: Device, t: Translate): ScopeValue {
  const spec = tileOf(device);
  const view = tileView(spec, device, t);
  const { stateText } = view;
  const is = isYes(spec, device, calmed(view, spec, device, t));
  return stateText ? { kind: 'words', text: stateText, since: sinceOf(spec, device), is, by: byOf(spec, device) } : { ...slotMain(device, undefined, t), is };
}

/** The room of a device; one that is in none has nothing to show. */
function roomOf(device: Device, { snapshot, t }: ScopeFacts): ScopeValue {
  if (!snapshot) return UNKNOWN;
  const id = roomIdOf(device, snapshot);
  return id === NO_ROOM ? EMPTY : named(snapshot.zones[id]!.name, t('rooms.unnamed'));
}

/** A name of the house itself, or the word of the app for what has none. */
const named = (name: string, unnamed: string): ScopeValue => (name.trim() ? sameWords(name.trim()) : words(unnamed));
const nameOf = (device: Device, t: Translate): string => device.name.trim() || t('tile.unnamed');

/** A name in two at its first dot; `of` is null without one. */
function split(name: string): { base: string; of: string | null } {
  const dot = name.indexOf('.');
  return dot === -1 ? { base: name, of: null } : { base: name.slice(0, dot), of: name.slice(dot + 1) };
}

/** A device of the text or something of it. Its name and its room stay known while it cannot be reached. */
function readSlot(base: string, of: string | null, slots: Slots, facts: ScopeFacts): ScopeValue {
  const { deviceId, capabilityId } = slots[base]!;
  const device = facts.getDevice(deviceId);
  if (!device) return of === null ? AWAY : UNKNOWN;
  const { t } = facts;
  const here = device.available && facts.away !== base;
  /** With what is behind its words under the name that it has here. */
  const own = (value: ScopeValue): ScopeValue => ('by' in value && value.by ? { ...value, by: value.by.map((id) => `${base}.${id}`) } : value);
  switch (of) {
    case null: return here ? own(slotMain(device, capabilityId, t)) : AWAY;
    case 'name': return named(device.name, t('tile.unnamed'));
    case 'room': return roomOf(device, facts);
    case 'state': return here ? own(stateOf(device, t)) : UNKNOWN;
    default: {
      const cap = capOf(device, of);
      if (!cap) return MISSING;
      return here ? { kind: 'cap', cap } : UNKNOWN;
    }
  }
}

/** What a text knows where it stands: its own devices, the clock, the net power of the house, and what its place counts. */
export function createScope(facts: ScopeFacts): ValueScope {
  const { t, now, place } = facts;
  // a text on a floor plan is about the device it stands with
  const noDevices = place === 'plan';
  const slots = (noDevices ? undefined : facts.slots) ?? {};
  const fixed = FIXED.filter(({ at }) => !at || at.includes(place));

  return {
    t, now, ...(noDevices ? { noDevices } : {}),
    read(name) {
      const known = fixed.find((one) => one.name === name);
      if (known) return known.read(facts);
      const { base, of } = split(name);
      if (Object.hasOwn(slots, base)) return readSlot(base, of, slots, facts);
      // it could be the name of a device that is still to be chosen
      return noDevices || slotNameProblem(base) !== null ? MISSING : of === null ? AWAY : UNKNOWN;
    },
    names() {
      const ofPlace = fixed.map(({ name, group, onlyIf }): ScopeName => ({ name, about: t(`valueText.about.${name}`), group, ...(onlyIf ? { onlyIf } : {}) }));
      const ofDevices = Object.entries(slots).flatMap(([base, { deviceId }]): ScopeName[] => {
        const device = facts.getDevice(deviceId);
        const values = device ? readableOf(device).map((cap) => [cap.id, cap.title.trim() || cap.id]) : [];
        const besides = (['name', 'room', 'state'] as const).map((of) => [of, t(`valueText.about.${of}`)]);
        return [{ name: base, about: device ? nameOf(device, t) : t('tile.gone'), group: 'slot' }, ...[...values, ...besides].map(([of, about]): ScopeName => ({ name: `${base}.${of}`, about: about!, group: 'slot' }))];
      });
      return [...ofPlace, ...ofDevices];
    },
  };
}

const CLOCK: ReadonlySet<string> = new Set(FIXED.filter(({ clock }) => clock).map(({ name }) => name));
const tellsAge = (nodes: readonly ValueNode[]): boolean => nodes.some((node) =>
  (node.type === 'value' ? node.formats.includes('age') : node.type === 'choice' && node.branches.some(({ then }) => tellsAge(then))));

/**
 * What a text has to follow to stay right, whichever of its choices is shown now. `own` is the device it stands with, when
 * it is about that one: every name is then of that device or of the clock, and the net power of the house is not known.
 */
export function needsOf(parsed: Parsed, slots: Slots | undefined, own?: string): { deviceIds: string[]; net: boolean; clock: boolean } {
  if (!parsed.ok) return { deviceIds: [], net: false, clock: false };
  const deviceIds = own === undefined
    ? parsed.names.flatMap(({ name }) => {
      const { base } = split(name);
      return slots && Object.hasOwn(slots, base) ? [slots[base]!.deviceId] : [];
    })
    : parsed.names.some(({ name }) => name !== 'net' && !CLOCK.has(name)) ? [own] : [];
  return {
    deviceIds: [...new Set(deviceIds)],
    net: own === undefined && parsed.names.some(({ name }) => name === 'net'),
    clock: parsed.names.some(({ name }) => CLOCK.has(name)) || tellsAge(parsed.nodes),
  };
}
