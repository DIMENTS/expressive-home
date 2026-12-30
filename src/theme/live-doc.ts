import type { HubLayout } from '../layout/types';
import type { SlotBinding } from '../value-text/types';
import type { ChosenLook } from './choose';
import { LIVE_LIMITS, readLive, type LiveTheme, type LiveValue } from './live-file';
import { isOwnThemeId } from './theme-file';

// What follows something in this house: the base colour of the house, and per theme what that follows. It is kept
// apart from the themes, which stay the plain ones that every version reads.

/** What the house itself follows; `south`: its seasons are those of the southern half of the world. */
export interface LiveHouse { seed?: LiveValue; south?: true }
export interface LooksLive { house?: LiveHouse; themes?: Record<string, LiveTheme> }
/** What changes of that: only what is named here. `seed`: null when the base colour of the house follows nothing any more. */
export interface LiveHouseChange { seed?: LiveValue | null; south?: boolean }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const own = <T>(record: Readonly<Record<string, T>> | undefined, key: string): T | undefined => (record !== undefined && Object.hasOwn(record, key) ? record[key] : undefined);

/** The document without its empty parts; undefined when nothing is left. */
function docOf(house: LiveHouse | undefined, themes: Record<string, LiveTheme>): LooksLive | undefined {
  const live: LooksLive = {
    ...(house && Object.keys(house).length > 0 ? { house } : {}),
    ...(Object.keys(themes).length > 0 ? { themes } : {}),
  };
  return Object.keys(live).length > 0 ? live : undefined;
}

/** The size of the whole document, as it is sent and kept. */
export const liveBytes = (live: LooksLive | undefined): number => (live ? new TextEncoder().encode(JSON.stringify(live)).length : 0);

/**
 * The document as it was kept or sent. The line of a theme that is not there stays: it does nothing, and the theme may
 * come back. Only when all of it is too large do lines go, first those of themes that are not among `here`, if given.
 */
export function normalizeLive(raw: unknown, here: readonly string[] = []): LooksLive | undefined {
  if (!isRecord(raw)) return undefined;
  const said = own(raw, 'house');
  const seed = isRecord(said) ? readLive({ seed: own(said, 'seed') })?.seed : undefined;
  const house: LiveHouse = { ...(seed ? { seed } : {}), ...(isRecord(said) && own(said, 'south') === true ? { south: true } : {}) };
  const lines = own(raw, 'themes');
  const themes = Object.fromEntries(Object.entries(isRecord(lines) ? lines : {}).flatMap(([id, line]): [string, LiveTheme][] => {
    const live = isOwnThemeId(id) ? readLive(line) : undefined;
    return live ? [[id, live]] : [];
  }));
  const least = [...Object.keys(themes).filter((id) => !here.includes(id)), ...Object.keys(themes).filter((id) => here.includes(id))];
  while (least.length > 0 && liveBytes(docOf(house, themes)) > LIVE_LIMITS.docBytes) delete themes[least.shift()!];
  return docOf(house, themes);
}

/** The document with what a theme follows now; null or nothing takes its line out. */
export function withThemeLive(live: LooksLive | undefined, id: string, next: LiveTheme | null): LooksLive | undefined {
  const { [id]: _old, ...rest } = live?.themes ?? {};
  return docOf(live?.house, next && Object.keys(next).length > 0 ? { ...live?.themes, [id]: next } : rest);
}

/** The document with this changed of what the house follows, and the rest of that as it was; null takes out all of it. */
export function withHouseLive(live: LooksLive | undefined, change: LiveHouseChange | null): LooksLive | undefined {
  const { seed = null, south = false } = change === null ? {} : { ...live?.house, ...change };
  return docOf({ ...(seed ? { seed } : {}), ...(south ? { south } : {}) }, live?.themes ?? {});
}

/**
 * The document with room for what was just put in it: where all of it is too large, the lines of themes that are not among
 * `here` go, as many as it takes. That can be too few of them: then what is there now is simply too much.
 */
export function withLiveRoom(live: LooksLive | undefined, here: readonly string[]): LooksLive | undefined {
  const gone = Object.keys(live?.themes ?? {}).filter((id) => !here.includes(id));
  let next = live;
  while (gone.length > 0 && liveBytes(next) > LIVE_LIMITS.docBytes) next = withThemeLive(next, gone.shift()!, null);
  return next;
}

/** What the base colour of one device follows, and its own lamp. */
export interface DeviceFollow { seed?: LiveValue; lamp?: SlotBinding }
export type FollowPlace = 'theme' | 'device' | 'house';
/** What the base colour follows. `lamp`: null while none is chosen, or when it follows no lamp. */
export interface Follow { value: LiveValue; lamp: SlotBinding | null; place: FollowPlace }

/** The name of the place of the lamp a base colour follows, unless a theme named its own. */
export const LAMP_SLOT = 'lamp';

/**
 * What the base colour follows, by the same rule as which fixed one counts: of a theme that keeps its own colour only
 * what that theme follows; otherwise what the device or the house chose, and the theme only where that chose nothing.
 * The lamp comes from the same place as the choice.
 */
export function followOf(input: { chosen: ChosenLook; live: LooksLive | undefined; device: DeviceFollow | null; slots: Pick<HubLayout, 'themeSlots' | 'houseSlots'> }): Follow | null {
  const { chosen: { file, seedFrom, seedChosen }, live, device, slots } = input;
  const follow = (value: LiveValue, place: FollowPlace): Follow => {
    if (value.source !== 'lamp') return { value, lamp: null, place };
    const slot = value.slot ?? LAMP_SLOT;
    const lamp = place === 'device' ? device?.lamp : own(place === 'house' ? slots.houseSlots : own(slots.themeSlots, file.id), slot);
    return { value, lamp: lamp ?? null, place };
  };
  if (seedFrom !== 'theme') {
    const value = seedFrom === 'device' ? device?.seed : live?.house?.seed;
    if (value) return follow(value, seedFrom);
    if (seedChosen) return null;
  }
  const value = own(live?.themes, file.id)?.seed;
  return value ? follow(value, 'theme') : null;
}
