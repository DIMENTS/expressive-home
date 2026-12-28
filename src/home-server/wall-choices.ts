import { cameraOf } from '../controls/camera';
import { NO_ROOM } from '../dashboard/types';
import type { HomeySnapshot } from '../homey/types';
import type { Translate } from '../i18n';
import { defaultHubLayout, OVERVIEW_ID, roomBoardId, ROOMS_ID, type HubLayout } from '../layout/types';
import { hasRooms, zonesWithDevices } from '../rooms/zones';
import type { PairedDevice } from './pairing';

// What the flow cards of the wall tablets offer while somebody types: the tablets, the dashboards, and the cameras.

/** A choice as Homey shows it in a list that fills while typing. */
export interface FlowChoice { id: string; name: string; description?: string }

/** The target that is every device with a rest screen in sight now. */
export const ALL_WALLS = 'all';

const fits = (query: string) => {
  const wanted = query.trim().toLocaleLowerCase();
  return (choice: FlowChoice): boolean => choice.name.toLocaleLowerCase().includes(wanted);
};

/** When a device was paired and last seen, in the language and time zone of the hub. */
function whenOf(device: PairedDevice, t: Translate, timeZone: string): string | undefined {
  const day = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', timeZone });
  const time = new Intl.DateTimeFormat(t.locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone });
  const at = (text: string): Date | null => {
    const date = new Date(text);
    return text !== '' && Number.isFinite(date.getTime()) ? date : null;
  };
  const [paired, seen] = [at(device.pairedAt), at(device.lastSeen)];
  const seenText = seen ? `${day.format(seen)} ${time.format(seen)}` : null;
  if (paired && seenText) return t('flow.wall.pairedSeen', { paired: day.format(paired), seen: seenText });
  if (paired) return t('flow.wall.paired', { date: day.format(paired) });
  return seenText ? t('flow.wall.seen', { date: seenText }) : undefined;
}

/**
 * All wall tablets first, then the devices at home, those that were a wall tablet among them first. A device paired
 * from outside is never reached, so it is not offered.
 */
export function tabletChoices(devices: readonly PairedDevice[], query: string, t: Translate, timeZone: string): FlowChoice[] {
  const home = devices
    .filter((device) => device.via !== 'cloud')
    .sort((a, b) => Number(b.wallSeen !== undefined) - Number(a.wallSeen !== undefined) || a.name.localeCompare(b.name, t.locale))
    .map((device): FlowChoice => {
      const description = whenOf(device, t, timeZone);
      return { id: device.id, name: device.wallSeen ? t('flow.wall.tablet', { name: device.name }) : device.name, ...(description ? { description } : {}) };
    });
  return [{ id: ALL_WALLS, name: t('flow.wall.all'), description: t('flow.wall.allHint') }, ...home].filter(fits(query));
}

/** The dashboards of the house, then the screen with the rooms and its rooms, as the page has them. */
export function boardChoices(layout: HubLayout | null, snapshot: HomeySnapshot | null, query: string, t: Translate): FlowChoice[] {
  const house = layout ?? defaultHubLayout();
  const boards = house.dashboards.map((board): FlowChoice => ({ id: board.id, name: board.name ?? t(board.id === OVERVIEW_ID ? 'nav.overview' : 'board.defaultName') }));
  const rooms = snapshot && house.rooms !== false && hasRooms(snapshot)
    ? [
      { id: ROOMS_ID, name: t('nav.rooms') },
      ...zonesWithDevices(snapshot, t.locale).map(({ zone }): FlowChoice => ({
        id: roomBoardId(zone?.id ?? NO_ROOM), name: zone ? zone.name.trim() || t('rooms.unnamed') : t('rooms.none'), description: t('flow.wall.room'),
      })),
    ]
    : [];
  return [...boards, ...rooms].filter(fits(query));
}

/** The cameras of the house by name, each with what it is and its room. A doorbell without a picture is no camera. */
export function cameraChoices(snapshot: HomeySnapshot | null, query: string, t: Translate): FlowChoice[] {
  if (!snapshot) return [];
  return Object.values(snapshot.devices)
    .filter((device) => cameraOf(device) !== null)
    .map((device): FlowChoice => {
      const zone = device.zoneId === null ? undefined : snapshot.zones[device.zoneId];
      const kind = t(device.deviceClass === 'doorbell' ? 'flow.wall.doorbell' : 'flow.wall.camera');
      const where = zone?.name.trim() ?? '';
      return { id: device.id, name: device.name.trim() || t('tile.unnamed'), description: where === '' ? kind : `${kind} · ${where}` };
    })
    .sort((a, b) => a.name.localeCompare(b.name, t.locale))
    .filter(fits(query));
}
