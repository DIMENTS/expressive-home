import { isGuarded } from '../controls/danger';
import type { DeviceTileSpec, PopupTarget, TapAction } from '../dashboard/types';
import type { Device, Flow } from '../homey/types';
import type { Translate } from '../i18n';
import { ROOMS_ID, roomBoardId } from '../layout/types';
import type { TileView } from '../ui/model/tile-view';

/** Where a tap can lead: the dashboards and the screen with the rooms that are shown, the flows, and the rooms by name. */
export interface Places {
  boards: readonly { id: string; name: string }[];
  flows: readonly Flow[];
  zones: Readonly<Record<string, string>>;
  /** What a pop-up shows, by name; null when it is gone. Absent where nothing opens as a pop-up. */
  popup?(target: PopupTarget): string | null;
}

/** What a tap on a device tile does, all checked: `default` is what the tile does of itself. */
export type TapDecision =
  | { do: 'default' }
  | { do: 'open' }
  | { do: 'nothing' }
  | { do: 'flow'; flowId: string; flowKind: 'flow' | 'advanced'; name: string; guarded: boolean }
  | { do: 'board'; boardId: string; name: string; kind: 'board' | 'rooms' | 'room' }
  | { do: 'popup'; target: PopupTarget; name: string }
  | { do: 'popup-gone'; target: PopupTarget };

/** What a pop-up shows, and nothing else of the tap that says so. */
export function popupTarget(from: PopupTarget): PopupTarget {
  if ('zoneId' in from) return { zoneId: from.zoneId };
  return { boardId: from.boardId, ...(from.sectionId === undefined ? {} : { sectionId: from.sectionId }) };
}

/** A device with something that is never done with one tap: a lock, a garage door, an alarm, an oven. */
export const guardedDevice = (device: Device | undefined): boolean => device !== undefined && Object.keys(device.capabilities).some((id) => isGuarded(device, id));

/**
 * Where a choice for a tile leads now. A flow that is gone opens the window; a dashboard or room that is gone, or the
 * rooms when they are not shown, gives back what the tile does of itself. A pop-up that is gone never does: a tile
 * that opens one must not suddenly switch something.
 */
export function leadsTo(choice: TapAction, device: Device | undefined, places: Places): TapDecision {
  const board = (id: string) => places.boards.find((item) => item.id === id);
  const rooms = board(ROOMS_ID);
  switch (choice.do) {
    case 'open': case 'nothing': return { do: choice.do };
    case 'flow': {
      const flow = places.flows.find((item) => item.id === choice.flowId);
      return flow ? { do: 'flow', flowId: choice.flowId, flowKind: choice.flowKind, name: flow.name, guarded: guardedDevice(device) } : { do: 'open' };
    }
    case 'popup': {
      const target = popupTarget(choice);
      const name = places.popup?.(target) ?? null;
      return name === null ? { do: 'popup-gone', target } : { do: 'popup', target, name };
    }
    case 'board': {
      const found = board(choice.boardId);
      return found ? { do: 'board', boardId: found.id, name: found.name, kind: 'board' } : { do: 'default' };
    }
    case 'rooms': return rooms ? { do: 'board', boardId: ROOMS_ID, name: rooms.name, kind: 'rooms' } : { do: 'default' };
    case 'room': {
      const name = Object.hasOwn(places.zones, choice.zoneId) ? places.zones[choice.zoneId] : undefined;
      return rooms && name !== undefined ? { do: 'board', boardId: roomBoardId(choice.zoneId), name, kind: 'room' } : { do: 'default' };
    }
  }
}

/** What a tap on this tile does now. A red tile with a tap of its own opens its window: whoever taps an alarm wants to see it. */
export function tapDecision(spec: DeviceTileSpec, view: TileView, device: Device | undefined, places: Places): TapDecision {
  if (!spec.tap) return { do: 'default' };
  return view.state === 'danger' ? { do: 'open' } : leadsTo(spec.tap, device, places);
}

/** What a screen reader hears of a tap of its own: "tik: start Avondsfeer"; nothing for what a tile does of itself. */
export function tapText(decision: TapDecision, t: Translate): string {
  switch (decision.do) {
    case 'default': return '';
    case 'open': return t('smart.tap.open');
    case 'nothing': return t('smart.tap.nothing');
    case 'flow': return t('smart.tap.flow', { name: decision.name.trim() || t('flows.unnamed') });
    case 'board': return decision.kind === 'rooms' ? t('smart.tap.rooms') : t(decision.kind === 'room' ? 'smart.tap.room' : 'smart.tap.board', { name: decision.name });
    case 'popup': return t('smart.tap.popup', { name: decision.name });
    case 'popup-gone': return t('smart.tap.popupGone');
  }
}
