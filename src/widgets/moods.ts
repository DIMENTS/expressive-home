// The moods of a hub: a name, a room and per device the states it sets. The hub does not say which one is on.

import type { WidgetSettingValue } from '../dashboard/types';
import type { Translate } from '../i18n/index';
import { cleanName } from '../layout/refs';
import { groupIds } from './more';
import { isRecord, itemsOf, rawId } from './raw';
import type { SettingDef } from './settings';

export interface Mood {
  id: string;
  name: string;
  /** The room it belongs to; null when it belongs to none. */
  zone: string | null;
  /**
   * Per device the names of the states it sets, such as `onoff` or `locked`; never their values. Null when the hub gave
   * them in a shape that cannot be read: then nobody can tell what the mood sets.
   */
  devices: Record<string, string[]> | null;
}

/** The names of the states of one device: from the hub `{ state: { … } }`, from the app on it already a list. */
const statesOf = (raw: unknown): string[] => {
  if (Array.isArray(raw)) return raw.flatMap((name) => rawId(name) ?? []);
  const state = isRecord(raw) ? raw['state'] : null;
  return isRecord(state) ? Object.keys(state).flatMap((name) => rawId(name) ?? []) : [];
};

/** The devices of a mood with the names of their states; null as soon as one of them, or all, cannot be read. */
function devicesOf(raw: unknown): Record<string, string[]> | null {
  if (!isRecord(raw)) return null;
  const devices: Record<string, string[]> = {};
  for (const [deviceId, state] of Object.entries(raw)) {
    if (rawId(deviceId) === null) return null;
    devices[deviceId] = statesOf(state);
  }
  return devices;
}

/** The moods as the hub (`GET /api/manager/moods/mood`) or the app on it gives them; broken ones are left out. */
export function moodsFrom(raw: unknown): Mood[] {
  return itemsOf(raw).flatMap((item): Mood[] => {
    const id = rawId(item['id']);
    const name = cleanName(typeof item['name'] === 'string' ? item['name'] : null);
    if (id === null || name === null) return [];
    return [{ id, name, zone: rawId(item['zone']), devices: devicesOf(item['devices']) }];
  });
}

/** The setting of a moods widget for every room. */
export const MOOD_ALL_ROOMS = '*';

/** The rooms that have moods, in the order of their first mood. */
export function moodRooms(moods: readonly Mood[]): string[] {
  return [...new Set(moods.flatMap((mood) => (mood.zone === null ? [] : [mood.zone])))];
}

/** The room a widget shows: the one chosen, else the first room with moods; null while there are none. */
export function chosenRoom(moods: readonly Mood[], settings: Readonly<Record<string, WidgetSettingValue>>): string | null {
  const zone = settings['zone'];
  if (typeof zone === 'string' && zone !== '') return zone;
  return moodRooms(moods)[0] ?? null;
}

/** The moods a widget shows: of its room (or all), only those chosen when any are, always in the order of the hub. */
export function shownMoods(moods: readonly Mood[], settings: Readonly<Record<string, WidgetSettingValue>>): Mood[] {
  const room = chosenRoom(moods, settings);
  if (room === null) return [];
  const chosen = new Set(groupIds(settings['moods']));
  return moods.filter((mood) => (room === MOOD_ALL_ROOMS || mood.zone === room) && (chosen.size === 0 || chosen.has(mood.id)));
}

/** The settings of a moods widget: the rooms with moods by name and all rooms, the moods of that room to tick, and more. */
export function moodSettings(moods: readonly Mood[], zones: readonly { id: string; name: string }[], zone: WidgetSettingValue | undefined, t: Translate): SettingDef[] {
  const rooms = moodRooms(moods);
  const room = chosenRoom(moods, { zone: zone ?? null });
  return [
    { id: 'zone', type: 'dropdown', title: t('widget.setting.room'), default: rooms[0] ?? MOOD_ALL_ROOMS, resets: ['moods'],
      values: [...rooms.map((id) => ({ id, title: zones.find((known) => known.id === id)?.name ?? t('moodWidget.someRoom') })), { id: MOOD_ALL_ROOMS, title: t('moodWidget.allRooms') }] },
    { id: 'moods', type: 'pick', title: t('widget.setting.moods'), none: t(moods.length === 0 ? 'moodWidget.none' : 'moodWidget.noneHere'),
      values: room === null ? [] : shownMoods(moods, { zone: room }).map((mood) => ({ id: mood.id, title: mood.name })) },
    { id: 'more', type: 'checkbox', title: t('widget.setting.moreMoods'), default: false },
  ];
}

/**
 * How many pills of these widths fit on so many rows of `room` wide with `gap` between, in the order they come: all
 * when they all fit, else as many as leave room for a "+N" of `plus` wide, and at least one. One wider than a row takes a
 * row, cut short.
 * Not measured yet (`room` 0): all.
 */
export function pillsThatFit(widths: readonly number[], room: number, gap: number, rows: number, plus: number): number {
  if (!(room > 0)) return widths.length;
  const fits = (list: readonly number[]): boolean => {
    let used = 1;
    let line = 0;
    for (const raw of list) {
      const width = Math.min(raw, room);
      if (line > 0 && line + gap + width > room) {
        used += 1;
        line = width;
      } else line += (line > 0 ? gap : 0) + width;
      if (used > rows) return false;
    }
    return true;
  };
  if (fits(widths)) return widths.length;
  for (let count = widths.length - 1; count > 0; count -= 1) if (fits([...widths.slice(0, count), plus])) return count;
  // never "+N" alone: the first then stands beside it, cut short
  return 1;
}
