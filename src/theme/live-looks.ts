import { followedIn, lampSeed, lampValue, liveStep, mixGround, seedBetween, sourceKey, type LampStand } from './live';
import { LIVE_MOMENTS, type LiveSource, type LiveTheme, type LiveValue } from './live-file';
import type { Blend } from './live-sources';
import { computeLook, type SeedShares, type Style } from './styles';
import type { Mode, ShownSettings } from './types';

// Every look that a theme can have by what it follows, whatever the time, the weather or the house: what is checked of a
// theme has to hold in each of them.

/** One look: `asked`, as the theme has it, and `shown`, as the app draws that back towards the fixed look where it would not read. */
export interface LiveLook { asked: Record<string, string>; shown(): Record<string, string> | null }

/** What a source gives: something between two moments, or the colour of a lamp. */
type Stand = Blend | LampStand;
type Source = readonly [key: string, value: LiveValue];
/** What each source gives, by its key; one that is not in it gives nothing, so what follows it has its fixed colour. */
type Stands = Readonly<Record<string, Stand>>;
/** What that comes to: main colours by their share, and values by their name without dashes. `lamp`: a lamp has a part in it. */
interface Step { seeds: SeedShares; values: Record<string, string>; lamp: boolean }

/** In how many steps the app goes from one moment to the next; the weather changes at once. A number can stay at any of them. */
const PARTS: Readonly<Record<LiveSource, number>> = { sky: 9, season: 14, value: 20, weather: 1, lamp: 1 };
/** Of what lies between two moments, of the moments of all sources together, and of several lamps apart, no more than so many: some from all over. */
const MOST = 64;
const spread = (count: number): number[] => Array.from({ length: Math.min(count, MOST) }, (_, at) => (count <= MOST ? at : Math.round((at * (count - 1)) / (MOST - 1))));

/** Every colour of a lamp. */
const LAMPS: readonly LampStand[] = Array.from({ length: 24 }, (_, at) => at * 15).flatMap((hue) => ([0, 1, 2] as const).map((strength) => ({ hue, strength })));

const momentsOf = ({ source }: LiveValue): readonly Stand[] => (source === 'lamp' ? LAMPS : LIVE_MOMENTS[source].map((moment) => ({ from: moment, to: moment, share: 0 })));

/** What lies between each moment and the next: those of the sky and of the season go round. */
function betweenOf({ source }: LiveValue): readonly Stand[] {
  const moments: readonly string[] = LIVE_MOMENTS[source];
  const parts = PARTS[source];
  return moments.flatMap((from, at) => {
    const to = moments[at + 1] ?? (source === 'value' ? null : moments[0]!);
    return to === null ? [] : Array.from({ length: parts - 1 }, (_, step) => ({ from, to, share: (step + 1) / parts }));
  });
}

/** Each source by itself, while the others give nothing. */
const alone = (sources: readonly Source[], standsOf: (value: LiveValue) => readonly Stand[]): Stands[] =>
  sources.flatMap(([key, value]) => standsOf(value).map((stand) => ({ [key]: stand })));

/** All lamps in the same colour, for each of those, and where there are more of them some colours of each while the others give nothing. */
function ofLamps(lamps: readonly Source[]): Stands[] {
  if (lamps.length === 0) return [];
  const apart = lamps.length > 1 ? alone(lamps, momentsOf) : [];
  return [...LAMPS.map((stand) => Object.fromEntries(lamps.map(([key]) => [key, stand]))), ...spread(apart.length).map((at) => apart[at]!)];
}

/** All sources at once, each at one of its moments. */
function together(sources: readonly Source[]): Stands[] {
  if (sources.length < 2) return [];
  const all = sources.map(([key, value]) => [key, momentsOf(value)] as const);
  return spread(all.reduce((count, [, { length }]) => count * length, 1)).map((which) => {
    let rest = which;
    return Object.fromEntries(all.map(([key, moments]) => {
      const at = rest % moments.length;
      // several lamps give more than a number can count exactly: whole it stays
      rest = Math.floor(rest / moments.length);
      return [key, moments[at]!];
    }));
  });
}

/**
 * The looks of a theme in light or in dark beside its fixed one: every moment of each source by itself, every colour of its
 * lamps, what lies between those moments, and the moments of all sources together. One at a time, for each takes a while.
 */
export function* eachLiveLook(style: Style, settings: ShownSettings & { mode: Mode }, live: LiveTheme): Generator<LiveLook, void, undefined> {
  const { seed } = live;
  const values = Object.entries(followedIn(live, style, settings.mode));
  const sources: Source[] = [...new Map([...(seed ? [seed] : []), ...values.map(([, value]) => value)].map((value) => [sourceKey(value), value]))];
  const isLamp = ([, { source }]: Source): boolean => source === 'lamp';
  /** The look with these main colours: nearly all the work, and the same few are asked for over and over. */
  const known = new Map<string, Record<string, string>>();
  const lookOf = (seeds: SeedShares): Record<string, string> => {
    const key = JSON.stringify(seeds);
    if (!known.has(key)) known.set(key, computeLook(style, settings, false, { seed: seeds }));
    return known.get(key)!;
  };

  /** What these give, as the app works it out; null when all of it is the fixed look. */
  const stepOf = (stands: Stands): Step | null => {
    const base = seed && stands[sourceKey(seed)];
    const seeds: SeedShares = !base ? [] : 'hue' in base ? [[lampSeed(base), 1]] : seedBetween(seed, base);
    const moving = values.flatMap(([name, value]) => {
      const stand = stands[sourceKey(value)];
      return stand && ('hue' in stand || [stand.from, stand.to].some((moment) => Object.hasOwn(value.colours, moment))) ? [{ name, colours: value.colours, stand }] : [];
    });
    if (seeds.length + moving.length === 0) return null;
    const bare = lookOf(seeds);
    const shown = moving.map(({ name, colours, stand }): [string, string] => {
      const still = bare[`--${name}`]!;
      if ('hue' in stand) return [name, lampValue(name, stand, bare)];
      const at = (moment: string): string => colours[moment] ?? still;
      return [name, mixGround(at(stand.from), at(stand.to), stand.share, bare)];
    });
    return { seeds, values: Object.fromEntries(shown), lamp: [base, ...moving.map(({ stand }) => stand)].some((stand) => stand !== undefined && 'hue' in stand) };
  };

  const between = alone(sources, betweenOf);
  // many of them come to the same colours
  const had = new Set<string>();
  for (const stands of [...alone(sources.filter((source) => !isLamp(source)), momentsOf), ...ofLamps(sources.filter(isLamp)), ...spread(between.length).map((at) => between[at]!), ...together(sources)]) {
    const step = stepOf(stands);
    const colours = JSON.stringify(step);
    if (!step || had.has(colours)) continue;
    had.add(colours);
    const { seeds, values: own, lamp } = step;
    yield {
      asked: { ...lookOf(seeds), ...Object.fromEntries(Object.entries(own).map(([name, value]) => [`--${name}`, value])) },
      shown: () => liveStep({ style, settings, dark: false, live: { seed: seeds, values: own }, lamp })?.tokens ?? null,
    };
  }
}

/** All of those at once. */
export const liveLooks = (...given: Parameters<typeof eachLiveLook>): LiveLook[] => [...eachLiveLook(...given)];
