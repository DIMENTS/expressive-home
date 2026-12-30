import { NO_ROOM } from '../dashboard/types';
import type { PlanView } from './types';

// Which room of the hub a room on a floor plan is, by its name. Nothing is linked by itself: this only says what fits.

export interface RoomLink { floorId: string; roomId: string; zoneId: string }
/** What somebody chose for a room; null is no room of the hub. */
export type RoomChoice = Omit<RoomLink, 'zoneId'> & { zoneId: string | null };
type Named = readonly { id: string; name: string }[];

/** A name without what two people write differently: capitals, spaces, dashes and accents. */
const plain = (name: string): string => name.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** The one room of the hub with this name. `rooms`: as the dashboard names them; what is in no room is not one. */
export function zoneFor(name: string, rooms: Named): string | null {
  const wanted = plain(name);
  const [first, ...more] = wanted === '' ? [] : rooms.filter((room) => room.id !== NO_ROOM && plain(room.name) === wanted);
  return first && more.length === 0 ? first.id : null;
}

/** Every room that has none yet and whose name fits one. A room that has one keeps it, also when that is gone. */
export const linksFor = ({ floors }: PlanView, rooms: Named): RoomLink[] => floors.flatMap((floor) => floor.rooms.flatMap(({ id, name, zone }) => {
  const zoneId = zone === undefined ? zoneFor(name, rooms) : null;
  return zoneId === null ? [] : [{ floorId: floor.id, roomId: id, zoneId }];
}));

/** The plan with these rooms linked, and nothing else changed; the same one when they all are as they were. */
export function withLinks(view: PlanView, links: readonly RoomChoice[]): PlanView {
  let changed = false;
  const floors = view.floors.map((floor) => {
    const own = links.filter(({ floorId }) => floorId === floor.id);
    const rooms = floor.rooms.map((room) => {
      const link = own.find(({ roomId }) => roomId === room.id);
      if (!link || link.zoneId === (room.zone ?? null)) return room;
      const { zone: _zone, ...rest } = room;
      return link.zoneId === null ? rest : { ...rest, zone: link.zoneId };
    });
    if (rooms.every((room, i) => room === floor.rooms[i])) return floor;
    changed = true;
    return { ...floor, rooms };
  });
  return changed ? { ...view, floors } : view;
}
