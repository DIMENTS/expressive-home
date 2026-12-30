import type { TileSpec } from '../../dashboard/types';
import type { Device, HomeySnapshot } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import type { PanelView } from '../../layout/board';
import { ROOMS_ID, type PanelCorner } from '../../layout/types';
import { ALARM_DANGER } from '../../recognition/table';
import type { LimitNote } from '../../smart/past';
import type { FullyInFrames } from '../../wall/fully-frames';
import { spanOf, type WidgetFile } from '../../widgets/widget-file';
import { ownWidgetId } from '../../widgets/widget-ref';
import type { IconName } from '../icons/icons';
import type { RailBoard } from '../screens/rail';
import { alarmChips } from './header-view';

// A panel over the whole screen: when it is drawn that way, the room its widget has to leave for what the dashboard draws
// over it, the alarms that stand there, and where the button in the corner leads to.

/** Why a panel is drawn as a usual one: the first of these that holds. */
export type NotFull = 'off' | 'tile' | 'safe' | 'editing' | 'popup' | 'fully';

/** `widget`: the file of the own widget on it. `popup`: it stands in a pop-up. `fully`, `framesFully`: the kiosk app of a wall tablet, and what its frames get of it. */
export interface FullAsk { panel: PanelView | null; widget: WidgetFile | null; safe: boolean; editing: boolean; popup: boolean; fully: boolean; framesFully: FullyInFrames }

/** Whether a tile can be over the whole screen: only an own widget of version 2 that says so in its sizes. */
export const canFull = (spec: TileSpec | null, widget: WidgetFile | null): boolean =>
  spec?.kind === 'widget' && widget !== null && ownWidgetId(spec.widget) === widget.id && widget.version === 2 && spanOf(widget).full;

/** Whether the panel is drawn over the whole screen now. What somebody chose stays kept when it is not. */
export function fullView({ panel, widget, safe, editing, popup, fully, framesFully }: FullAsk): { full: true; corner: PanelCorner } | { full: false; why: NotFull } {
  if (!panel?.full) return { full: false, why: 'off' };
  const why: NotFull | null = !canFull(panel.tile, widget) ? 'tile'
    : safe ? 'safe'
      : editing ? 'editing'
        : popup ? 'popup'
          : fully && framesFully !== 'no' ? 'fully' : null;
  return why === null ? { full: true, corner: panel.corner } : { full: false, why };
}

/**
 * The room a widget over the whole screen leaves at its sides for what the dashboard draws there, in pixels of its own box.
 * `corner`: the square in that corner where the button is.
 */
export interface WidgetInsets { top: number; right: number; bottom: number; left: number; corner?: { at: PanelCorner; size: number } }

/**
 * What is measured for it. `ring`: how far the box of the widget stays from every edge of the screen. `safe`: the safe
 * edges of the screen. `strip`: how far what stands at the top reaches down from the edge of the screen, 0 without any.
 */
export interface FullMeasures { ring: number; safe: { top: number; right: number; bottom: number; left: number }; strip: number; corner: { at: PanelCorner; size: number; gap: number } | null }

/** Whole pixels, never below 0; what could not be measured is nothing. */
const pixels = (length: number): number => (Number.isFinite(length) ? Math.max(0, Math.ceil(length)) : 0);

export function insetsOf({ ring, safe, strip, corner }: FullMeasures): WidgetInsets {
  const side = (reach: number): number => pixels(reach - ring);
  const sides = { top: side(Math.max(strip || 0, safe.top || 0)), right: side(safe.right), bottom: side(safe.bottom), left: side(safe.left) };
  if (!corner) return sides;
  const { at, size, gap } = corner;
  // the button stays out of the safe edges of its own corner
  const edge = Math.max(gap, (at === 'tl' || at === 'tr' ? safe.top : safe.bottom) || 0, (at === 'tl' || at === 'bl' ? safe.left : safe.right) || 0);
  return { ...sides, corner: { at, size: pixels(edge + size + gap) } };
}

/** Whether there is nothing new to tell the widget. */
export const sameInsets = (a: WidgetInsets | null, b: WidgetInsets | null): boolean => a === b || (a !== null && b !== null
  && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left && a.corner?.at === b.corner?.at && a.corner?.size === b.corner?.size);

/** An alarm as it stands over the whole screen; `since`: when it began, where that is known. */
export interface FullAlarm { id: string; deviceId: string; device: string; alarm: string; room: string | null; since: number | null }

/**
 * The same alarms as those of the header, with none left out: the newest first, one without a time last. `worst`: a fire
 * before water, and that before a limit, where there is room for one; the newest first of the same.
 */
export function fullAlarms(devices: Device[], zones: HomeySnapshot['zones'], limits: readonly LimitNote[], t: Translate, order: 'newest' | 'worst' = 'newest'): FullAlarm[] {
  const byId = new Map(devices.map((device) => [device.id, device]));
  const alarms = alarmChips(devices, limits, t).map(({ id, deviceId }): FullAlarm => {
    const device = byId.get(deviceId);
    const zoneId = device?.zoneId ?? null;
    const room = (zoneId !== null && Object.hasOwn(zones, zoneId) ? zones[zoneId]!.name.trim() : '') || null;
    // the value of a limit is measured anew all the time: that says nothing of when it went past
    const limit = limits.find((note) => note.id === id);
    if (limit) return { id, deviceId, device: limit.name, alarm: limit.full, room, since: null };
    const capabilityId = id.slice(deviceId.length + 1);
    const cap = device?.capabilities[capabilityId];
    const since = Date.parse(cap?.lastUpdated ?? '');
    return { id, deviceId, device: device?.name ?? '', alarm: cap?.title ?? capabilityId, room, since: Number.isNaN(since) ? null : since };
  });
  const when = ({ since }: FullAlarm): number => since ?? Number.NEGATIVE_INFINITY;
  const grave = ({ id, deviceId }: FullAlarm): number => {
    const at = order === 'worst' ? ALARM_DANGER.indexOf(byId.get(deviceId)?.capabilities[id.slice(deviceId.length + 1)]?.baseId ?? '') : 0;
    return at < 0 ? ALARM_DANGER.length : at;
  };
  return alarms.sort((a, b) => grave(a) - grave(b) || (when(a) === when(b) ? a.device.localeCompare(b.device, t.locale) : when(b) - when(a)));
}

/** Where a tap in the menu of the corner leads to: a dashboard, the rooms, a window, or the way out of kiosk mode. */
export type CornerGo = { board: string } | 'rooms' | 'theme' | 'settings' | 'edit' | 'lock';
/** `name`: of a dashboard; empty for what is none, which the menu names itself. `seeThrough`: it is outside the bar. */
export interface CornerItem { go: CornerGo; name: string; icon: IconName; current: boolean; seeThrough: boolean }

const plainItem = (go: Exclude<CornerGo, object>, icon: IconName, current = false): CornerItem => ({ go, name: '', icon, current, seeThrough: false });

/**
 * What stands in that menu. `boards`: those of the bar, in its order; one outside the bar only while it is open, and the
 * rooms last when the bar shows them. In kiosk mode only the lock stands in the place of the rest.
 */
export function cornerItems({ boards, active, rooms, kiosk, canArrange, phone }: { boards: readonly RailBoard[]; active: string; rooms: boolean; kiosk: boolean; canArrange: boolean; phone: boolean }): { boards: CornerItem[]; rest: CornerItem[] } {
  const shown = boards.filter(({ id, hidden }) => id !== ROOMS_ID && (!hidden || id === active));
  return {
    boards: [
      ...shown.map(({ id, name, icon, hidden }): CornerItem => ({ go: { board: id }, name, icon, current: id === active, seeThrough: hidden === true })),
      ...(rooms ? [plainItem('rooms', 'meeting_room', active === ROOMS_ID)] : []),
    ],
    rest: kiosk ? [plainItem('lock', 'lock')] : [plainItem('theme', 'palette'), plainItem('settings', 'settings'), ...(canArrange && !phone ? [plainItem('edit', 'edit')] : [])],
  };
}
