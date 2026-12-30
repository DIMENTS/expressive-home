import { slotNameProblem } from '../value-text/types';
import { DASHBOARD_ROLES, isProtectedName } from './bases';
import { isValidSeed } from './engine';
import { VALUE_LAYERS, type ValueLayer } from './look';
import { entryOf } from './values/catalogue';
import { checkColour, checkValue } from './values/kinds';

// Colours that follow the house: the base colour or a value of a theme with a colour per moment of the sky, the weather
// or the season, between two colours by a number, or the colour of a lamp. Read from a file, a code, the hub or the
// browser, checked part by part; what is wrong falls away.

export type LiveSource = 'sky' | 'weather' | 'season' | 'lamp' | 'value';

/** The moments of a source, in the order they are shown; a lamp has none, it gives the colour itself. */
export const LIVE_MOMENTS = {
  sky: ['night', 'morning', 'day', 'evening'],
  weather: ['sun', 'partly', 'cloud', 'rain', 'snow', 'storm', 'fog'],
  season: ['spring', 'summer', 'autumn', 'winter'],
  value: ['low', 'high'],
  lamp: [],
} as const satisfies Record<LiveSource, readonly string[]>;

export interface LiveValue {
  source: LiveSource;
  /** Per moment; a moment that is not there has the fixed value. For the base colour a hex colour. */
  colours: Record<string, string>;
  /** The name of the place of the lamp, or of the device of a value: never which one that is in this house. */
  slot?: string;
  /** Of a value: which one of the device, or 'net' for the net power of the whole house, which has no place. */
  prop?: string;
  /** Of a value: where the first colour ends and the second begins, in the unit of the hub; either may be the higher one. */
  from?: number;
  to?: number;
}

/** By layer and name, as the values of a theme; `seed` is what the base colour follows. */
export interface LiveTheme extends Partial<Record<ValueLayer, Record<string, LiveValue>>> { seed?: LiveValue }

/** At most this many values in a theme, the base colour among them, moments in a value, and bytes for all themes together. */
export const LIVE_LIMITS = { values: 24, moments: 8, docBytes: 262_144 } as const;

const VALUE_LENGTH = 200;
/** The name of something of a device, as the hub writes it, such as measure_power.phase1. */
const PROP = /^[A-Za-z][\w-]*(?:\.[\w-]+)*$/;
const PROP_LENGTH = 64;
/** What stands for the whole house in place of something of a device. */
const NET = 'net';

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = (record: Record<string, unknown>, key: string): unknown => (Object.hasOwn(record, key) ? record[key] : undefined);

/** Whether a value of a theme, by its name without dashes, can follow something: a colour that is not the dashboard's own. */
export const mayFollow = (name: string): boolean =>
  !isProtectedName(`--${name}`) && !DASHBOARD_ROLES.has(`--${name}`) && entryOf(name)?.kind.kind === 'colour';

/** The parts of a list, split at the commas outside brackets; null when the brackets do not match. */
export function listOf(text: string): string[] | null {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === ',' && depth === 0) { parts.push(''); continue; }
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (depth < 0) return null;
    parts[parts.length - 1] += char;
  }
  return depth === 0 ? parts.map((part) => part.trim()) : null;
}

/** A plain gradient: whole degrees and two to four colours, each at a whole percentage or none. */
function checkGradient(text: string): string | null {
  const inside = /^linear-gradient\((.*)\)$/.exec(text)?.[1];
  const [turn, ...stops] = (inside === undefined ? null : listOf(inside)) ?? [''];
  const degrees = /^(\d{1,3})deg$/.exec(turn!)?.[1];
  if (degrees === undefined || Number(degrees) > 360 || stops.length < 2 || stops.length > 4) return null;
  const written = stops.map((stop) => {
    const [, colour, at] = /^(.*?)(?: (\d{1,3})%)?$/.exec(stop)!;
    const checked = checkColour(colour!);
    if (checked === null || Number(at ?? 0) > 100) return null;
    return at === undefined ? checked : `${checked} ${Number(at)}%`;
  });
  return written.includes(null) ? null : `linear-gradient(${Number(degrees)}deg, ${written.join(', ')})`;
}

/** The value of a moment as that name allows it, written anew: a colour, or a plain gradient where a style has one too; null for anything else. */
export function checkLiveValue(name: string, raw: string): string | null {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!mayFollow(name) || text.length > VALUE_LENGTH) return null;
  const kind = entryOf(name)!.kind as { plain?: boolean; also: readonly string[] };
  if (kind.plain) return checkValue(entryOf(name)!.kind, text);
  return checkColour(text) ?? (kind.also.some((other) => other.startsWith('linear-gradient(')) ? checkGradient(text) : null);
}

const checkSeed = (raw: string): string | null => (isValidSeed(raw) ? raw.toLowerCase() : null);

const isSource = (source: unknown): source is LiveSource => typeof source === 'string' && Object.hasOwn(LIVE_MOMENTS, source);
/** Which one of a device; never a name every object has. */
const isProp = (prop: unknown): prop is string => typeof prop === 'string' && prop.length <= PROP_LENGTH && PROP.test(prop) && !(prop in {});

/** What a source needs beside its colours, and nothing else; null when that is not all there. */
function needsOf(source: LiveSource, raw: Record<string, unknown>): Pick<LiveValue, 'slot' | 'prop' | 'from' | 'to'> | null {
  if (source !== 'lamp' && source !== 'value') return {};
  const [slot, prop, from, to] = ['slot', 'prop', 'from', 'to'].map((key) => own(raw, key));
  const place = typeof slot === 'string' && slotNameProblem(slot) === null ? { slot } : null;
  if (source === 'lamp') return place;
  if (!isProp(prop) || typeof from !== 'number' || typeof to !== 'number' || !Number.isFinite(from) || !Number.isFinite(to) || from === to) return null;
  return prop === NET ? { prop, from, to } : place && { ...place, prop, from, to };
}

/** One value; what is wrong with a moment is named, and null is a value that cannot be followed at all. */
function readValue(raw: unknown, at: string, check: (text: string) => string | null, dropped: string[]): LiveValue | null {
  const source = isRecord(raw) ? own(raw, 'source') : undefined;
  if (!isRecord(raw) || !isSource(source)) return null;
  const needs = needsOf(source, raw);
  if (!needs) return null;
  const moments: readonly string[] = LIVE_MOMENTS[source];
  const given = own(raw, 'colours');
  const colours = Object.entries(isRecord(given) ? given : {}).flatMap(([moment, text], i): [string, string][] => {
    const checked = i < LIVE_LIMITS.moments && moments.includes(moment) && typeof text === 'string' ? check(text) : null;
    if (checked === null) dropped.push(`${at}.${moment}`);
    return checked === null ? [] : [[moment, checked]];
  });
  return { source, colours: Object.fromEntries(colours), ...needs };
}

/** What a theme follows, as it may be kept; undefined when that is nothing. What fell away is named in `dropped`. */
export function readLive(raw: unknown, dropped: string[] = []): LiveTheme | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    dropped.push('live');
    return undefined;
  }
  let count = 0;
  const take = (value: unknown, at: string, check: ((text: string) => string | null) | null): LiveValue | null => {
    const read = check === null || count >= LIVE_LIMITS.values ? null : readValue(value, at, check, dropped);
    if (read === null) dropped.push(at);
    else count += 1;
    return read;
  };
  const live: LiveTheme = {};
  const seed = own(raw, 'seed');
  if (seed !== undefined) {
    const read = take(seed, 'live.seed', checkSeed);
    if (read) live.seed = read;
  }
  for (const layer of VALUE_LAYERS) {
    const values = own(raw, layer);
    if (values === undefined) continue;
    if (!isRecord(values)) {
      dropped.push(`live.${layer}`);
      continue;
    }
    const kept = Object.entries(values).flatMap(([name, value]): [string, LiveValue][] => {
      const read = take(value, `live.${layer}.${name}`, mayFollow(name) ? (text) => checkLiveValue(name, text) : null);
      return read ? [[name, read]] : [];
    });
    if (kept.length > 0) live[layer] = Object.fromEntries(kept);
  }
  dropped.push(...Object.keys(raw).filter((key) => key !== 'seed' && !(VALUE_LAYERS as readonly string[]).includes(key)).map((key) => `live.${key}`));
  return Object.keys(live).length > 0 ? live : undefined;
}

/** Everything in it that follows something, the base colour first. */
const valuesOf = (live: LiveTheme | undefined): LiveValue[] => (live ? [...(live.seed ? [live.seed] : []), ...VALUE_LAYERS.flatMap((layer) => Object.values(live[layer] ?? {}))] : []);

/** How many values follow something, the base colour among them. */
export const liveCount = (live: LiveTheme | undefined): number => valuesOf(live).length;

/** The places a house has to fill in, each once and in the order they come: with a lamp, or with a device that has the number. */
export function liveSlots(live: LiveTheme | undefined): { name: string; for: 'lamp' | 'number' }[] {
  const places = new Map<string, 'lamp' | 'number'>();
  for (const { source, slot } of valuesOf(live)) {
    // a lamp that gives a number too is still asked for as a lamp
    if (slot !== undefined && (source === 'lamp' || !places.has(slot))) places.set(slot, source === 'lamp' ? 'lamp' : 'number');
  }
  return [...places].map(([name, what]) => ({ name, for: what }));
}

/** The sky as it is filled in beforehand for the base colour: by day the base colour itself. */
export const SKY_FILLED: LiveValue = Object.freeze({ source: 'sky', colours: Object.freeze({ night: '#2b4c8c', morning: '#e08a4f', evening: '#a4588c' }) });
