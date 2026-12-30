import { sectionFor } from '../dashboard/classify';
import type { WidgetSettingValue, WidgetTileSpec } from '../dashboard/types';
import { assetName } from '../files/resolve';
import type { Device, HomeySnapshot } from '../homey/types';
import { zonesInOrder } from '../rooms/zones';
import { groupIds } from './more';
import { pickedWord } from './picked';
import type { SettingType } from './settings';
import { STORE_ID } from './stores';
import { WIDGET_KINDS, type WidgetFile, type WidgetSettingFile } from './widget-file';

/** The most devices one widget gets of all its settings together. */
export const DEVICES_MAX = 200;

/** What a placed widget may use: what its settings chose, worked out for the house as it is now. */
export interface Chosen {
  /** At most DEVICES_MAX, always in the same order: by setting, by room as the house orders them, then by name. */
  devices: string[];
  /** Per setting the devices that belong to it, each of them also in `devices`. */
  groups: Record<string, string[]>;
  /** How many devices there were before the limit. */
  found: number;
  flows: string[];
  boards: string[];
  /** Per setting the name of the file, without what comes before it. */
  assets: Record<string, string>;
  store: string | null;
}

type House = Pick<HomeySnapshot, 'devices' | 'zones'>;

const ID = /^[a-z0-9][^\s,]{0,99}$/i;
/** After a room: with the rooms inside it. */
const INSIDE = '/*';
/** A kind, and whether it keeps to the room of the setting its own setting names. */
const KIND = /^([a-z]+)(@here)?$/;
/** Which devices fall outside the most may not depend on the language of a screen. */
const LANGUAGE = 'en';
const DEVICE_TYPES: readonly SettingType[] = ['device', 'devices', 'zone', 'class'];

/** The devices of the house in the order a widget gets them, and which of them a setting chose. */
function readerOf(house: House, valueOf: (id: string) => WidgetSettingValue | undefined): (setting: WidgetSettingFile) => string[] {
  const rooms = zonesInOrder(house.zones, LANGUAGE);
  const place = new Map(rooms.map(({ id }, index) => [id, index]));
  const names = new Intl.Collator(LANGUAGE);
  const devices = Object.values(house.devices)
    .map((device) => ({ device, at: place.get(device.zoneId ?? '') ?? rooms.length }))
    .sort((a, b) => a.at - b.at || names.compare(a.device.name, b.device.name) || (a.device.id < b.device.id ? -1 : 1))
    .map(({ device }) => device);

  const roomsIn = (value: WidgetSettingValue | undefined): ReadonlySet<string> => {
    const text = typeof value === 'string' ? value : '';
    const id = text.endsWith(INSIDE) ? text.slice(0, -INSIDE.length) : text;
    const found = new Set(place.has(id) ? [id] : []);
    // the set grows while it is gone through; rooms that point at each other are in it once
    if (id !== text) for (const at of found) for (const { id: inner, parentId } of rooms) if (parentId === at) found.add(inner);
    return found;
  };
  const inside = (device: Device, some: ReadonlySet<string>): boolean => device.zoneId !== null && some.has(device.zoneId);

  /** Whether a device belongs to what a setting chose; null when it chose nothing. */
  const belongs = (setting: WidgetSettingFile): ((device: Device) => boolean) | null => {
    const value = valueOf(setting.id);
    if (typeof value !== 'string') return null;
    switch (setting.type) {
      case 'device': return ({ id }) => id === value;
      case 'devices': {
        const some = new Set(groupIds(value).slice(0, setting.max));
        return (device) => some.has(device.id) && (setting.kind === undefined || sectionFor(device) === setting.kind);
      }
      case 'zone': {
        const some = roomsIn(value);
        return (device) => inside(device, some);
      }
      case 'class': {
        const [, name, here] = KIND.exec(pickedWord('class', value) ?? '') ?? [];
        const kind = WIDGET_KINDS.find((one) => one === name);
        if (kind === undefined || (setting.kind !== undefined && setting.kind !== kind)) return null;
        const some = here ? roomsIn(setting.zone === undefined ? null : valueOf(setting.zone)) : null;
        return (device) => (some === null || inside(device, some)) && sectionFor(device) === kind;
      }
      default: return null;
    }
  };
  return (setting) => {
    const of = belongs(setting);
    return of ? devices.filter(of).map(({ id }) => id) : [];
  };
}

/**
 * What the settings of a placed widget chose. Of a widget of version 2 only what the house has now, so a device that comes
 * into a chosen room belongs to it at once, and one that leaves it no longer does; without a house (null) nothing.
 */
export function chosenOf(widget: WidgetFile, spec: WidgetTileSpec, house: House | null): Chosen {
  const valueOf = (id: string): WidgetSettingValue | undefined => (Object.hasOwn(spec.settings, id) ? spec.settings[id] : undefined);
  // version 1 names each device itself, and gets the id as it was kept
  const kept = (value: WidgetSettingValue | undefined): value is string => typeof value === 'string' && (widget.version === 1 ? value !== '' : ID.test(value));
  const idsOf = (type: SettingType, read = (value: WidgetSettingValue | undefined) => value): string[] => [...new Set(widget.settings.filter((setting) => setting.type === type).map(({ id }) => read(valueOf(id))).filter(kept))];
  const devicesOf = widget.version === 1 ? ({ id }: WidgetSettingFile) => [valueOf(id)].filter(kept) : house ? readerOf(house, valueOf) : () => [];

  const groups = widget.settings.filter(({ type }) => DEVICE_TYPES.includes(type)).map((setting) => [setting.id, devicesOf(setting)] as const);
  const all = [...new Set(groups.flatMap(([, ids]) => ids))];
  const devices = all.slice(0, DEVICES_MAX);
  const given = new Set(devices);
  return {
    devices,
    groups: Object.fromEntries(groups.map(([id, ids]) => [id, ids.filter((one) => given.has(one))])),
    found: all.length,
    flows: idsOf('flow'), boards: idsOf('board', (value) => pickedWord('board', value)),
    assets: Object.fromEntries(widget.settings.filter(({ type }) => type === 'asset').flatMap(({ id }) => {
      const name = assetName(pickedWord('asset', valueOf(id)) ?? '');
      return name === null ? [] : [[id, name]];
    })),
    store: widget.settings.filter(({ type }) => type === 'store').map(({ id }) => valueOf(id)).find((value): value is string => typeof value === 'string' && STORE_ID.test(value)) ?? null,
  };
}
