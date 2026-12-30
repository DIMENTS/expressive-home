/** A device, or one value of it, under a name in a text; without a value its main one. */
export interface SlotBinding { deviceId: string; capabilityId?: string }
/** The devices of a text by name. Read them with Object.hasOwn: a name in a text can be any word. */
export type Slots = Record<string, SlotBinding>;
/** A text with values between braces, such as "Outside {outside}", and the devices it names. */
export interface ValueText { text: string; slots?: Slots }
/** Where a text with values can stand. */
export type ValuePlace = 'greeting' | 'title' | 'heroName' | 'heroLine' | 'note' | 'plan';

/** The limits of a text with values. */
export const VALUE_TEXT_LIMITS = {
  length: { greeting: 160, title: 120, heroName: 120, heroLine: 120, note: 500, plan: 120 },
  values: 40, choices: 20, depth: 4, slots: 8, slotName: 24, steps: 1000, output: 1000,
} as const;

/** Why a name cannot be used for a device in a text. */
export type SlotNameProblem = 'empty' | 'shape' | 'reserved' | 'capability' | 'taken';

const SHAPE = /^[a-z][a-z0-9_]*$/;
/** What a text can say without a device, the words of its conditions, and names every object has. */
const RESERVED: ReadonlySet<string> = new Set([
  'value', 'state', 'name', 'room', 'level', 'greeting', 'net', 'time', 'date', 'day', 'on', 'count', 'alarm', 'line', 'active', 'warn', 'unavailable', 'hour', 'minute', 'weekday',
  'if', 'elif', 'else', 'end', 'and', 'or', 'not', 'true', 'false',
  'constructor', 'prototype', 'toString',
]);
/** The values of devices, by their whole name or by how it begins. */
const CAPABILITY = /^(?:(?:dim|onoff|locked|button|presence)$|(?:measure|meter|alarm|target|light|volume|speaker|windowcoverings|thermostat|garagedoor|homealarm|vacuumcleaner)_)/;

/** What is wrong with a name for a device in a text, or null; `taken` are the names it already has. */
export function slotNameProblem(name: string, taken: readonly string[] = []): SlotNameProblem | null {
  if (name === '') return 'empty';
  if (name.length > VALUE_TEXT_LIMITS.slotName || !SHAPE.test(name)) return 'shape';
  if (RESERVED.has(name)) return 'reserved';
  if (CAPABILITY.test(name)) return 'capability';
  return taken.includes(name) ? 'taken' : null;
}

const MAX_ID_LENGTH = 200;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (record: Record<string, unknown>, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);
/** An id of the hub: text of a sane length, and never a name every object has, such as `__proto__`. */
const isId = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= MAX_ID_LENGTH && !(value in Object.prototype);

function bindingOf(raw: unknown): SlotBinding | null {
  if (!isRecord(raw)) return null;
  const deviceId = own(raw, 'deviceId');
  const capabilityId = own(raw, 'capabilityId');
  if (!isId(deviceId)) return null;
  if (capabilityId === undefined) return { deviceId };
  // a value that cannot be read never quietly becomes the main value of the device
  return isId(capabilityId) ? { deviceId, capabilityId } : null;
}

/** The devices of a text as they are stored: what is wrong falls away; undefined when none is left. */
export function slotsOf(raw: unknown): Slots | undefined {
  if (!isRecord(raw)) return undefined;
  const slots = Object.entries(raw).flatMap(([name, value]): [string, SlotBinding][] => {
    const binding = slotNameProblem(name) === null ? bindingOf(value) : null;
    return binding ? [[name, binding]] : [];
  }).slice(0, VALUE_TEXT_LIMITS.slots);
  return slots.length > 0 ? Object.fromEntries(slots) : undefined;
}

/**
 * A stored text with values, or undefined when there is none. One that is too long for its place is refused and never
 * cut off, for half a condition would be left; only a note has more than one line. One on a floor plan is about the device
 * it stands under, so it names no others.
 */
export function valueTextOf(raw: unknown, place: ValuePlace): ValueText | undefined {
  const typed = isRecord(raw) ? own(raw, 'text') : undefined;
  if (!isRecord(raw) || typeof typed !== 'string') return undefined;
  const text = place === 'note' ? typed : typed.replace(/\r\n|[\r\n]/g, ' ');
  if (text.trim() === '' || [...text].length > VALUE_TEXT_LIMITS.length[place]) return undefined;
  const slots = place === 'plan' ? undefined : slotsOf(own(raw, 'slots'));
  return { text, ...(slots ? { slots } : {}) };
}
