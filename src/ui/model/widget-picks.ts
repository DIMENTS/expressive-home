import type { WidgetTileSpec } from '../../dashboard/types';
import { sectionFor } from '../../dashboard/classify';
import type { Device } from '../../homey/types';
import type { Translate } from '../../i18n';
import { zonesInOrder } from '../../rooms/zones';
import { chosenOf } from '../../widgets/chosen';
import { pickedValue, pickedWord } from '../../widgets/picked';
import type { SettingDef } from '../../widgets/settings';
import { WIDGET_FILE_FORMAT, WIDGET_KINDS, type WidgetFile2, type WidgetKind } from '../../widgets/widget-file';
import type { House } from './room-picks';

// What the settings of an own widget can choose from, and what a choice comes down to. How a room and a kind are kept is
// what chosenOf reads.

export { roomPicks, type House, type RoomPick } from './room-picks';

/** A chosen room as it is kept: by itself, or with the rooms inside it. */
export const roomValue = (id: string, inside: boolean): string => (inside ? `${id}/*` : id);
/** The room that was chosen; null when none was. */
export function readRoom(value: unknown): { id: string; inside: boolean } | null {
  if (typeof value !== 'string' || value === '') return null;
  return value.endsWith('/*') ? { id: value.slice(0, -2), inside: true } : { id: value, inside: false };
}

/** A chosen kind as it is kept: in the whole house, or in the room of another setting. */
export const kindValue = (kind: WidgetKind, here: boolean): string => pickedValue('class', here ? `${kind}@here` : kind);
/** The kind that was chosen; null when none was. */
export function readKind(value: unknown): { kind: WidgetKind; here: boolean } | null {
  const [name, where, ...more] = pickedWord('class', value)?.split('@') ?? [];
  const kind = WIDGET_KINDS.find((one) => one === name);
  return kind === undefined || more.length > 0 || (where !== undefined && where !== 'here') ? null : { kind, here: where === 'here' };
}

/** The names of the first devices that a setting of a room or a kind chooses by itself, and how many there are, whatever a widget gets at most. */
export function chosenHere({ id, type, kind, zone }: SettingDef, spec: WidgetTileSpec, house: House, t: Translate): { count: number; names: string[] } {
  if (type !== 'zone' && type !== 'class') return { count: 0, names: [] };
  const only: WidgetFile2 = {
    format: WIDGET_FILE_FORMAT, version: 2, id: 'one', name: {}, description: {}, icon: null, widgetVersion: '', html: '', css: '', js: '', texts: {}, permissions: ['devices'],
    sizes: { cols: [1, 1], rows: [1, 1], panel: false, full: false },
    settings: [{ id, type, title: {}, ...(kind === undefined ? {} : { kind }), ...(zone === undefined ? {} : { zone }) }],
  };
  const { found, devices } = chosenOf(only, spec, house);
  return { count: found, names: devices.slice(0, 2).map((one) => nameOf(house.devices[one]!, t)) };
}

const nameOf = (device: Device, t: Translate): string => device.name.trim() || t('tile.unnamed');

/** Devices to choose one by one, of one kind or of any, per room in the order of the house and by name; those in no room last. */
export function devicesPerRoom(house: House, kind: WidgetKind | undefined, t: Translate): { id: string | null; title: string; devices: { id: string; title: string }[] }[] {
  const perRoom = new Map<string | null, { id: string; title: string }[]>();
  for (const device of Object.values(house.devices)) {
    if (kind !== undefined && sectionFor(device) !== kind) continue;
    const room = device.zoneId !== null && Object.hasOwn(house.zones, device.zoneId) ? device.zoneId : null;
    const here = perRoom.get(room) ?? [];
    here.push({ id: device.id, title: nameOf(device, t) });
    perRoom.set(room, here);
  }
  const names = new Intl.Collator(t.locale);
  return [...zonesInOrder(house.zones, t.locale).map(({ id, name }) => ({ id, title: name })), { id: null, title: t('rooms.none') }]
    .flatMap((room) => { const devices = perRoom.get(room.id); return devices ? [{ ...room, devices: devices.sort((a, b) => names.compare(a.title, b.title)) }] : []; });
}
