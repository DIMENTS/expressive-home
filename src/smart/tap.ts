import { isGuarded } from '../controls/danger';
import type { DeviceTileSpec } from '../dashboard/types';
import type { Device, Flow } from '../homey/types';
import type { Translate } from '../i18n';
import { ROOMS_ID, roomBoardId } from '../layout/types';
import type { TileView } from '../ui/model/tile-view';

/** Where a tap can lead: the dashboards and the screen with the rooms that are shown, the flows, and the rooms by name. */
export interface Places {
  boards: readonly { id: string; name: string }[];
  flows: readonly Flow[];
  zones: Readonly<Record<string, string>>;
}

/** What a tap on a device tile does, all checked: `default` is what the tile does of itself. */
export type TapDecision =
  | { do: 'default' }
  | { do: 'open' }
  | { do: 'nothing' }
  | { do: 'flow'; flowId: string; flowKind: 'flow' | 'advanced'; name: string; guarded: boolean }
  | { do: 'board'; boardId: string; name: string; kind: 'board' | 'rooms' | 'room' };

/** A device with something that is never done with one tap: a lock, a garage door, an alarm, an oven. */
export const guardedDevice = (device: Device | undefined): boolean => device !== undefined && Object.keys(device.capabilities).some((id) => isGuarded(device, id));

/**
 * What a tap on this tile does now. A red tile opens its window: whoever taps an alarm wants to see it. A flow that is
 * gone opens the window too; a dashboard or room that is gone, or the rooms when they are not shown, gives back what
 * the tile does of itself.
 */
export function tapDecision(spec: DeviceTileSpec, view: TileView, device: Device | undefined, places: Places): TapDecision {
  const tap = spec.tap;
  if (!tap) return { do: 'default' };
  if (view.state === 'danger') return { do: 'open' };
  const board = (id: string) => places.boards.find((item) => item.id === id);
  const rooms = board(ROOMS_ID);
  switch (tap.do) {
    case 'open': case 'nothing': return { do: tap.do };
    case 'flow': {
      const flow = places.flows.find((item) => item.id === tap.flowId);
      return flow ? { do: 'flow', flowId: tap.flowId, flowKind: tap.flowKind, name: flow.name, guarded: guardedDevice(device) } : { do: 'open' };
    }
    case 'board': {
      const found = board(tap.boardId);
      return found ? { do: 'board', boardId: found.id, name: found.name, kind: 'board' } : { do: 'default' };
    }
    case 'rooms': return rooms ? { do: 'board', boardId: ROOMS_ID, name: rooms.name, kind: 'rooms' } : { do: 'default' };
    case 'room': {
      const name = Object.hasOwn(places.zones, tap.zoneId) ? places.zones[tap.zoneId] : undefined;
      return rooms && name !== undefined ? { do: 'board', boardId: roomBoardId(tap.zoneId), name, kind: 'room' } : { do: 'default' };
    }
  }
}

/** What a screen reader hears of a tap of its own: "tik: start Avondsfeer"; nothing for what a tile does of itself. */
export function tapText(decision: TapDecision, t: Translate): string {
  switch (decision.do) {
    case 'default': return '';
    case 'open': return t('smart.tap.open');
    case 'nothing': return t('smart.tap.nothing');
    case 'flow': return t('smart.tap.flow', { name: decision.name });
    case 'board': return decision.kind === 'rooms' ? t('smart.tap.rooms') : t(decision.kind === 'room' ? 'smart.tap.room' : 'smart.tap.board', { name: decision.name });
  }
}
