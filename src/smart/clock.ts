import { isDeviceTile, type DeviceTileSpec, type ShowRule, type TileSpec } from '../dashboard/types';
import type { Translate } from '../i18n';
import type { Store } from '../state/store';
import { tileView, type TileState } from '../ui/model/tile-view';
import { limitLevels, type Level } from './limits';
import { allHold, type Devices } from './rules';
import { belongsHere, type ScreenKind } from './screens';

/** How long something stays after its reason went: a value that swings around a limit does not make it come and go. */
export const HOLD_MS = 60_000;

export interface WatchedTile { spec: TileSpec; sectionId: string }
/** A section to look at: with conditions or a choice of screens of its own, or with a tile that has some. */
export interface WatchedSection { id: string; show?: ShowRule[]; screens?: ScreenKind[]; tileIds: string[] }
/** The tiles and sections of a house with something to look at. A section here has all its tiles here. */
export interface Watch { tiles: WatchedTile[]; sections: WatchedSection[] }

export interface TileSmart {
  /** Hidden by its conditions, or because it does not belong on this screen. */
  hidden: boolean;
  /** Hidden because it does not belong on this screen, whatever its conditions say. */
  elsewhere: boolean;
  /** The colour of the whole tile: an alarm of any of its values, attention of a sensor or tank. */
  level: Level | null;
  /** Per value with limits: the colour of that value. */
  levels: Record<string, Level | null>;
}

/** Per item, since when its reason went (null while it holds); per value, the colour shown and since when it is less. */
export interface Memory {
  shown: Map<string, number | null>;
  colours: Map<string, { level: Level | null; since: number | null }>;
}

interface SectionSmart {
  hidden: boolean;
  /** Hidden because it, or every tile in it, does not belong on this screen. */
  elsewhere: boolean;
  /** Of a section that does not belong on this screen the tiles that are there all the same: those in alarm. Null for all of them. */
  only: ReadonlySet<string> | null;
}

export interface Settled { tiles: Map<string, TileSmart>; sections: Map<string, SectionSmart>; memory: Memory; next: number | null }

/** A value of a tile that is past one of its limits now, as its colour shows it. */
export interface PastLimit { spec: DeviceTileSpec; key: string; level: Level }

/** Every value past a limit now, of the tiles that are watched, in their order. */
export function pastLimits(watch: Watch, tiles: ReadonlyMap<string, TileSmart>): PastLimit[] {
  return watch.tiles.flatMap(({ spec }) => {
    const levels = isDeviceTile(spec) ? tiles.get(spec.id)?.levels ?? {} : {};
    return isDeviceTile(spec) ? Object.entries(levels).flatMap(([key, level]) => (level === null ? [] : [{ spec, key, level }])) : [];
  });
}

const RANK: Record<Level, number> = { warn: 1, alarm: 2 };
const rank = (level: Level | null): number => (level === null ? 0 : RANK[level]);

/**
 * Whether something is shown, by whether its reason holds now and since when it does not: at once when it holds, a
 * minute after it stopped; what is seen for the first time without its reason is hidden at once.
 */
function held(key: string, holds: boolean, now: number, before: Memory, after: Memory): { shown: boolean; until: number | null } {
  if (holds) {
    after.shown.set(key, null);
    return { shown: true, until: null };
  }
  const was = before.shown.get(key);
  const since = was === undefined ? now - HOLD_MS : was ?? now;
  after.shown.set(key, since);
  return now - since < HOLD_MS ? { shown: true, until: since + HOLD_MS } : { shown: false, until: null };
}

/** The colour of a whole tile: an alarm in any value; attention too, but in a tile of more values only per value. */
function levelOf(spec: TileSpec, all: readonly (Level | null)[]): Level | null {
  return all.includes('alarm') ? 'alarm' : spec.kind !== 'multi' && all.includes('warn') ? 'warn' : null;
}

/** The colour of one value: more at once, less a minute after it became less. */
function colour(key: string, raw: Level | null, now: number, before: Memory, after: Memory): { level: Level | null; until: number | null } {
  const was = before.colours.get(key);
  if (!was || rank(raw) >= rank(was.level)) {
    after.colours.set(key, { level: raw, since: null });
    return { level: raw, until: null };
  }
  const since = was.since ?? now;
  if (now - since >= HOLD_MS) {
    after.colours.set(key, { level: raw, since: null });
    return { level: raw, until: null };
  }
  after.colours.set(key, { level: was.level, since });
  return { level: was.level, until: since + HOLD_MS };
}

/**
 * What is shown and in which colour now, by the conditions, the screen, the values, the time and what was remembered;
 * and the first moment at which that changes by itself. A tile in alarm is always shown, on every screen, and so is its
 * section; both stay a minute after the alarm. Another screen counts at once. Without a screen everything belongs here.
 */
export function settle(watch: Watch, devices: Devices, t: Translate, now: number, before: Memory, screen: ScreenKind | null = null): Settled {
  const after: Memory = { shown: new Map(), colours: new Map() };
  let next: number | null = null;
  const until = (at: number | null): void => { if (at !== null && (next === null || at < next)) next = at; };
  const tiles = new Map<string, TileSmart>();
  const danger = new Set<string>();
  // in alarm by the colour that is held, and by the values of now: what is kept by an alarm goes with its colour
  const dangerNow = new Set<string>();
  // kept by an alarm where it does not belong itself, or its section does not
  const kept = new Set<string>();
  const bound = new Set(watch.sections.flatMap(({ id, screens }) => (screens ? [id] : [])));
  for (const { spec, sectionId } of watch.tiles) {
    const device = isDeviceTile(spec) && Object.hasOwn(devices, spec.deviceId) ? devices[spec.deviceId] : undefined;
    const raw = isDeviceTile(spec) ? limitLevels(spec, device, spec.limits) : {};
    const levels = Object.fromEntries(Object.entries(raw).map(([key, level]): [string, Level | null] => {
      // remembered with its limits: a limit that is changed, or typed digit by digit, counts at once
      const shown = colour(`${spec.id}/${key}/${JSON.stringify(isDeviceTile(spec) ? spec.limits?.[key] ?? null : null)}`, level, now, before, after);
      until(shown.until);
      return [key, shown.level];
    }));
    const state = isDeviceTile(spec) ? tileView(spec, device, t).state : null;
    const level = levelOf(spec, Object.values(levels));
    const self: TileState | null = state === null ? null : level === 'alarm' ? 'danger' : state;
    const selfNow: TileState | null = state === null ? null : levelOf(spec, Object.values(raw)) === 'alarm' ? 'danger' : state;
    if (self === 'danger') danger.add(spec.id);
    if (selfNow === 'danger') dangerNow.add(spec.id);
    const shown = held(`t:${spec.id}`, selfNow === 'danger' || allHold(spec.show, devices, selfNow), now, before, after);
    until(shown.until);
    if (spec.screens || bound.has(sectionId)) {
      const alarm = held(`a:${spec.id}`, selfNow === 'danger', now, before, after);
      until(alarm.until);
      if (alarm.shown || self === 'danger') kept.add(spec.id);
    }
    const elsewhere = !belongsHere(spec.screens, screen) && !kept.has(spec.id);
    tiles.set(spec.id, { hidden: elsewhere || (!shown.shown && self !== 'danger'), elsewhere, level, levels });
  }
  const sections = new Map<string, SectionSmart>();
  for (const section of watch.sections) {
    const alarm = section.tileIds.some((id) => danger.has(id));
    const own = held(`s:${section.id}`, section.tileIds.some((id) => dangerNow.has(id)) || allHold(section.show, devices, null), now, before, after);
    until(own.until);
    const every = (what: 'hidden' | 'elsewhere'): boolean => section.tileIds.length > 0 && section.tileIds.every((id) => tiles.get(id)?.[what] === true);
    const only = belongsHere(section.screens, screen) ? null : new Set(section.tileIds.filter((id) => kept.has(id)));
    const elsewhere = only?.size === 0 || every('elsewhere');
    sections.set(section.id, { hidden: elsewhere || (!alarm && (!own.shown || every('hidden'))), elsewhere, only });
  }
  return { tiles, sections, memory: after, next };
}

export interface SmartClock {
  /** Look at these from now on; what was known of a tile or section that stays is kept. */
  watch(next: Watch): void;
  tile(id: string): TileSmart | undefined;
  sectionHidden(id: string): boolean;
  /** Whether a section is hidden because it, or every tile in it, does not belong on this screen. */
  sectionElsewhere(id: string): boolean;
  /** Of a section that does not belong on this screen the tiles that are there all the same: those in alarm. Null for all of them. */
  sectionOnly(id: string): ReadonlySet<string> | null;
  /** Every value past a limit now: for the rest screen, the header, the rooms and the screen at night. */
  pastLimits(): PastLimit[];
  /** Looks again: this has become another kind of screen. */
  refresh(): void;
  /** Hears when anything of it changed. */
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

interface ClockDeps {
  store: Store;
  t: () => Translate;
  now?: () => number;
  /** What kind of screen this is now; without it everything belongs here. */
  screen?: () => ScreenKind;
}

/**
 * One per house: it listens to the devices the tiles and sections look at, keeps since when each reason went, and has
 * one timer for the first moment something has to go or change colour. Tiles, sections, columns and the rest screen
 * all ask it, so they always agree.
 */
export function createSmartClock(deps: ClockDeps): SmartClock {
  const now = deps.now ?? (() => Date.now());
  let current: Watch = { tiles: [], sections: [] };
  let memory: Memory = { shown: new Map(), colours: new Map() };
  let state: Omit<Settled, 'memory' | 'next'> = { tiles: new Map(), sections: new Map() };
  let plain = '';
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unlisten: (() => void)[] = [];
  const listeners = new Set<() => void>();

  function recompute(): void {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    const at = now();
    const devices = Object.fromEntries(deps.store.getDevices().map((device) => [device.id, device]));
    const settled = settle(current, devices, deps.t(), at, memory, deps.screen?.() ?? null);
    memory = settled.memory;
    state = { tiles: settled.tiles, sections: settled.sections };
    if (settled.next !== null) timer = setTimeout(recompute, Math.max(0, settled.next - at));
    const next = JSON.stringify([[...settled.tiles], [...settled.sections].map(([id, { only, ...rest }]) => [id, rest, only && [...only]])]);
    if (next === plain) return;
    plain = next;
    for (const listener of [...listeners]) listener();
  }

  function listen(): void {
    for (const stop of unlisten) stop();
    const ids = new Set<string>();
    const rules = (rules: readonly ShowRule[] | undefined): void => { for (const rule of rules ?? []) if ('value' in rule) ids.add(rule.value.deviceId); };
    for (const { spec } of current.tiles) {
      if (isDeviceTile(spec)) ids.add(spec.deviceId);
      rules(spec.show);
    }
    for (const section of current.sections) rules(section.show);
    unlisten = [...[...ids].map((id) => deps.store.subscribeDevice(id, recompute)), deps.store.subscribeStructure(recompute)];
  }

  return {
    watch(next: Watch): void {
      current = next;
      listen();
      recompute();
    },
    tile: (id) => state.tiles.get(id),
    sectionHidden: (id) => state.sections.get(id)?.hidden === true,
    sectionElsewhere: (id) => state.sections.get(id)?.elsewhere === true,
    sectionOnly: (id) => state.sections.get(id)?.only ?? null,
    pastLimits: () => pastLimits(current, state.tiles),
    refresh: recompute,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    dispose(): void {
      for (const stop of unlisten) stop();
      unlisten = [];
      if (timer !== null) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}
