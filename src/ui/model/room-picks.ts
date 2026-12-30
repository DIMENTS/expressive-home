import type { HomeySnapshot } from '../../homey/types';
import { zoneIcon, zonesInOrder } from '../../rooms/zones';
import type { IconName } from '../icons/icons';

// The rooms that a setting of an own widget can choose from. Apart from what a choice comes down to: only the windows need that.

export type House = Pick<HomeySnapshot, 'devices' | 'zones'>;

/** A room to choose. `inside`: it has rooms inside it; `devices`: how many there are in it and in those. */
export interface RoomPick { id: string; title: string; icon: IconName; inside: boolean; devices: number }

/** The rooms of a house in its order. */
export function roomPicks(house: House, locale: string): RoomPick[] {
  const rooms = zonesInOrder(house.zones, locale);
  const own = new Map<string, number>();
  for (const { zoneId } of Object.values(house.devices)) if (zoneId !== null) own.set(zoneId, (own.get(zoneId) ?? 0) + 1);
  const children = new Map<string, string[]>();
  for (const { id, parentId } of rooms) if (parentId !== null && parentId !== id) children.set(parentId, [...(children.get(parentId) ?? []), id]);
  return rooms.map(({ id, name, icon }) => {
    // the set grows while it is gone through; rooms that point at each other are in it once
    const all = new Set([id]);
    for (const room of all) for (const inner of children.get(room) ?? []) all.add(inner);
    return { id, title: name, icon: zoneIcon(icon), inside: all.size > 1, devices: [...all].reduce((sum, room) => sum + (own.get(room) ?? 0), 0) };
  });
}
