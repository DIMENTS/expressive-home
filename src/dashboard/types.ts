import type { Backdrop, TileIconFile } from '../layout/types';
import type { PlanSpot, PlanView } from '../plan/types';
import type { ScreenKind } from '../smart/screens';
import type { TileTemplate } from '../templates/types';
import type { ValueText } from '../value-text/types';

export type SectionKind = 'lights' | 'switches' | 'climate' | 'covers' | 'media' | 'household' | 'vehicles' | 'water' | 'cameras' | 'security' | 'other' | 'flows';
export const SECTION_ORDER: SectionKind[] = ['lights', 'switches', 'climate', 'covers', 'media', 'household', 'vehicles', 'water', 'cameras', 'security', 'other', 'flows'];
export interface CapRef { deviceId: string; capabilityId: string }
export type TileSize = 'single' | 'wide';
/** Width of a section in a flowing grid; absent is 1 column. */
export type SectionSpan = 1 | 2 | 3 | 'full';
/** Free tile width in columns; absent follows size ('single' -> 1, 'wide' -> 2; for flow half-width). */
export type TileCols = 1 | 2 | 3 | 4;
/** Free tile height in rows; absent is 1 row. */
export type TileRows = 1 | 2 | 3;
/**
 * What every tile can carry: an own name and icon, absent or null follows the hub and the app; the name of a photo, or an
 * icon of the library, in the place of the icon, which goes before it; what draws it, absent is as the theme; and, as
 * drawn, how wide it is on a phone, absent is single.
 */
type TileLook = { label?: string | null; icon?: string | null; photo?: string; iconFile?: TileIconFile; template?: TileTemplate; phoneSize?: TileSize; cols?: TileCols; rows?: TileRows } & Smart;
/**
 * One condition for showing a tile or section. `self`: what the tile itself shows, on a tile of a device only. A number
 * is in the unit the dashboard shows; `above` alone is more than, `below` alone less than, both is from one to the other.
 */
export type ShowRule =
  | { self: 'active' | 'alarm' }
  | { value: CapRef; is: boolean }
  | { value: CapRef; above?: number; below?: number }
  | { value: CapRef; oneOf: string[] };
/** What a pop-up shows: a dashboard, one section of it, or a room. */
export type PopupTarget = { boardId: string; sectionId?: string } | { zoneId: string };
/** What a tap on a tile of a device does instead of what it does by itself. */
export type TapAction =
  | { do: 'open' } | { do: 'nothing' }
  | { do: 'flow'; flowId: string; flowKind: 'flow' | 'advanced' }
  | { do: 'board'; boardId: string } | { do: 'rooms' } | { do: 'room'; zoneId: string }
  | ({ do: 'popup' } & PopupTarget);
/** What holding a tile of a device, or tapping it twice, does; `self` is what the tile does of itself: on or off, or press. */
export type GestureAction = TapAction | { do: 'self' };
/** Coloured at, or past, either side. */
export interface LimitRange { above?: number; below?: number }
/** Per value of a tile (its capability id; TANK_LEVEL for the level of a tank): when it asks attention and when it is an alarm. */
export type Limits = Record<string, { warn?: LimitRange; alarm?: LimitRange }>;
/** The level of a tank, also when it is worked out from what is in it: limits stand under this key. */
export const TANK_LEVEL = 'level';
/** Absent is always shown, the tap of the tile itself, no colour at a limit, what holding always did, no double tap, and every screen. */
export type Smart = { show?: ShowRule[]; tap?: TapAction; limits?: Limits; hold?: GestureAction; double?: GestureAction; screens?: ScreenKind[] };
/** How a camera tile refreshes its snapshot. */
export type CameraRefreshMode = 'auto' | 'passive' | 'interval' | 'manual';
/** How a camera image fits inside its tile frame. */
export type CameraFit = 'cover' | 'contain';
/** A linked quick action shown in the camera detail window (at most 3). */
export type CameraQuickAction =
  | { kind: 'device'; deviceId: string; capabilityId?: string }
  | { kind: 'flow'; flowId: string; flowKind: 'flow' | 'advanced' };
/** A tile of a device of a house: it looks up what the device can do every time, so it holds only the device. */
export type HouseKind = 'climate' | 'cover' | 'media' | 'guard' | 'fan' | 'vacuum' | 'appliance' | 'charger' | 'car' | 'mower' | 'fridge' | 'cooking' | 'humidity' | 'camera';
export const HOUSE_KINDS: readonly HouseKind[] = ['climate', 'cover', 'media', 'guard', 'fan', 'vacuum', 'appliance', 'charger', 'car', 'mower', 'fridge', 'cooking', 'humidity', 'camera'];
export type TileSpec =
  | TileLook & { kind: 'light'; id: string; deviceId: string; size: TileSize; onoffCapabilityId: string | null; dimCapabilityId: string }
  | TileLook & { kind: 'switch'; id: string; deviceId: string; size: TileSize; onoffCapabilityId: string; detailCapabilityId: string | null }
  | TileLook & { kind: 'tank'; id: string; deviceId: string; size: TileSize; levelCapabilityId: string | null; volumeCapabilityId: string | null; capacityCapabilityId: string | null }
  | TileLook & { kind: 'button'; id: string; deviceId: string; size: TileSize; capabilityId: string }
  /** `trend`: when wide, the last 24 hours as a soft area behind the value; absent is off, so tiles from before stay as they were. */
  | TileLook & { kind: 'sensor'; id: string; deviceId: string; size: TileSize; capabilityId: string; showCapabilityTitle: boolean; trend?: boolean }
  | TileLook & { kind: 'multi'; id: string; deviceId: string; size: TileSize; capabilityIds: string[] }
  | TileLook & { kind: 'generic'; id: string; deviceId: string; size: TileSize; capabilityId: string | null }
  | TileLook & { kind: Exclude<HouseKind, 'camera'>; id: string; deviceId: string; size: TileSize }
  | TileLook & { kind: 'camera'; id: string; deviceId: string; size: TileSize; imageId?: string; refreshMode?: CameraRefreshMode; fit?: CameraFit; quickActions?: CameraQuickAction[] }
  | TileLook & { kind: 'flow'; id: string; flowId: string; flowKind: 'flow' | 'advanced'; size: 'single' }
  | TileLook & WidgetFields;
/** One setting of a placed widget. */
export type WidgetSettingValue = string | number | boolean | null;
/**
 * A widget: one of the app ('clock', 'note', 'board'), an own one ('own:<id>') or one of an app on the hub
 * ('app:<app>/<widget>'), with the settings of this one tile. `values`: the text of a note when it has values in it;
 * the text in its settings is what stands there without them.
 */
export interface WidgetFields { kind: 'widget'; id: string; size: TileSize; widget: string; settings: Record<string, WidgetSettingValue>; values?: ValueText }
const KINDS: readonly string[] = ['light', 'switch', 'tank', 'button', 'sensor', 'multi', 'generic', 'flow', 'widget', ...HOUSE_KINDS];
/** Another version of the app can have stored a kind that this one does not draw. */
export const isKnownKind = (kind: string): boolean => KINDS.includes(kind);
export type DeviceTileSpec = Exclude<TileSpec, { kind: 'flow' } | { kind: 'widget' }>;
export type WidgetTileSpec = Extract<TileSpec, { kind: 'widget' }>;
/** A tile of one device: not a flow, not a widget. */
export const isDeviceTile = (spec: TileSpec): spec is DeviceTileSpec => spec.kind !== 'flow' && spec.kind !== 'widget';
export type FlowTileSpec = Extract<TileSpec, { kind: 'flow' }>;
/** The room of devices that are in none. */
export const NO_ROOM = 'none';
/** `id` is unique within a dashboard, also when the same kind of section later appears once per zone. */
export type SectionLayoutKind = SectionKind | 'own';
/** A floor plan as it is drawn: the plan, the places per tile, and the tiles whose device or flow is gone. */
export interface DrawnPlan {
  view: PlanView;
  spots: Readonly<Record<string, readonly PlanSpot[]>>;
  gone: readonly { tileId: string; ref: string; label: string | null; spots: readonly PlanSpot[] }[];
}
/** `name` and `icon` are the owner's own; absent or null follows the app. */
export interface Section {
  id: string; kind: SectionLayoutKind; titleKey: string; tiles: TileSpec[]; name?: string | null; icon?: string | null; show?: ShowRule[];
  /** The screens it is on; absent is every screen. */
  screens?: ScreenKind[];
  /** The room it is of, or NO_ROOM; absent for a section of nothing but its tiles. */
  zone?: string;
  /** Width in a flowing grid; absent is 1 column. */
  span?: SectionSpan;
  /** Absent is framed; false draws the tiles directly on the page. */
  frame?: false;
  /** Absent shows the section heading; false hides it outside edit mode. */
  heading?: false;
  /** Drawn as one row that opens it as a pop-up; absent is drawn whole. */
  folded?: true;
  /** The title when it has values in it; `name` is what stands there without them. */
  title?: ValueText;
  /** Absent shows what the heading counts or measures beside the title; false leaves it out. */
  counter?: false;
  /** A photo behind its tiles. */
  backdrop?: Backdrop;
  /** The floor plan its tiles stand on. */
  plan?: DrawnPlan;
}
/** Whether a section is of one kind of device or of one room. */
export type Grouping = 'type' | 'zone';
/** What the section of a room is called when it has no name. */
export const roomTitleKey = (zoneId: string): string => (zoneId === NO_ROOM ? 'rooms.none' : 'rooms.unnamed');
/** The identity of the section of a room. */
export const zoneSectionId = (zoneId: string): string => `own:zone:${zoneId.replace(/[^a-z0-9_-]/gi, '_')}`;
/** The identity of a section when the dashboard is grouped by type. */
export function sectionId(grouping: 'type', kind: SectionKind): string {
  return `${grouping}:${kind}`;
}
export type HeroStat = { role: 'solar' | 'consumption' | 'shore'; ref: CapRef } | { role: 'net' } | { role: 'value'; ref: CapRef };
export interface HeroSpec {
  kind: 'battery' | 'solar' | 'consumption' | 'own';
  deviceIds: string[]; primary: CapRef; timeToGo: CapRef | null; stats: HeroStat[];
  /** Own hero: the line under the number, its name, and the sources of "Netto laden". */
  line?: CapRef | null; name?: string | null; net?: { solar: CapRef; consumption: CapRef } | null;
  /** Own hero: its name and the text of its line when they have values in them; without them `name` and `line`. */
  nameText?: ValueText; lineText?: ValueText;
}
/** The fixed section id of the hero, for its own colour; it cannot clash with a section of a kind. */
export const HERO_SECTION_ID = 'hero:main';
export interface Dashboard { hero: HeroSpec | null; sections: Section[] }
/** `locale` sorts names in the language of the app; Dutch when absent. */
export interface GenerateOptions { grouping: Grouping; locale?: string }
