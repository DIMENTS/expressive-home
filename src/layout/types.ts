import type { CapRef, GestureAction, Limits, SectionLayoutKind, SectionSpan, ShowRule, TapAction, TileCols, TileRows, TileSize, TileSpec } from '../dashboard/types';
import type { PlanSpot, PlanView } from '../plan/types';
import type { ScreenKind } from '../smart/screens';
import type { TileTemplate } from '../templates/types';
import type { Slots, ValueText } from '../value-text/types';

/** The column a section stands in. */
export type Column = 'left' | 'right';

/** Number of columns on a wide screen for a flowing grid dashboard. */
export type GridColumns = 1 | 2 | 3 | 4;

/** The corner of the screen in which the button of a panel over the whole screen stands: bottom or top, right or left. */
export type PanelCorner = 'br' | 'bl' | 'tr' | 'tl';

/**
 * Dashboard arrangement; absent is the standard two-column 7:5 layout. `full`: a panel over the whole screen, without the
 * rail; what cannot is drawn as a usual panel. `corner`: only beside `full`; absent is 'br'. `pages`: for a small panel on
 * the wall (pages.ts), never in the bar; `value` stands at the top of it beside the time, absent is nothing.
 */
export type BoardArrangement =
  | { kind: 'grid'; columns: GridColumns }
  | { kind: 'panel'; hideHeader?: true; full?: true; corner?: PanelCorner }
  | { kind: 'pages'; value?: ValueText };

/** The id of the Overzicht: the one dashboard that always exists and the only one that can be automatic. */
export const OVERVIEW_ID = 'overview';

/** The screen with the rooms, and a room: open as a dashboard is, but never stored; no dashboard can have such an id. */
export const ROOMS_ID = 'view:rooms';
const ROOM = 'room:';
export const roomBoardId = (roomId: string): string => `${ROOM}${roomId}`;
/** The room of such an id, or null. */
export const roomOfBoard = (boardId: string): string | null => (boardId.startsWith(ROOM) ? boardId.slice(ROOM.length) : null);

/**
 * A tile as it is stored. `source`: the whole device (or flow), or one value of it.
 * `size` is the truth; a spec gets it when the tile is drawn. `phoneSize`: its width on a phone, once somebody chose
 * one; absent, a phone follows `size`, except for a lamp (see `phoneSizeOf`).
 */
export interface TileLayout {
  id: string; spec: TileSpec; size: TileSize; label: string | null; icon: string | null; source: 'device' | 'value'; phoneSize?: TileSize;
  /** Free width in columns; absent follows size. */
  cols?: TileCols;
  /** Free height in rows; absent is 1 row. */
  rows?: TileRows;
  /** Only shown when all of these hold; absent is always. */
  show?: ShowRule[];
  /** A tile of a device only; absent does what the tile does by itself. */
  tap?: TapAction;
  /** A sensor, tank or multi-value tile only. */
  limits?: Limits;
  /** A tile of a device only; absent does what holding it always did. */
  hold?: GestureAction;
  /** A tile of a device only; absent has no double tap, so that a tap never waits for a second one. */
  double?: GestureAction;
  /** Only drawn on these screens; absent is every screen. */
  screens?: ScreenKind[];
  /** The name of a photo in the place of the icon, which stays for when it is not there. Not for a tank or a camera. */
  photo?: string;
  /**
   * An icon of the library in the place of `icon`, which stays for when it is not there. Never beside a photo; not for a
   * tank, a camera or a widget.
   */
  iconFile?: TileIconFile;
  /** What draws it, with the devices for that; false is the plain tile, and absent is as the theme. Not for a camera or a widget. */
  template?: TileTemplate;
  /** Where it stands on the floor plan of its section, at most four places; absent is beneath the plan. Not for a widget. */
  at?: PlanSpot[];
}

/**
 * An icon by its name in the library, 'asset:kachel', never an address. `colours`: in its own; absent is in one, that of
 * the tile.
 */
export interface TileIconFile { file: string; colours?: true }

/** What of a photo stays in view where it does not fit: whole percents from the left and from the top. */
export type Focus = [x: number, y: number];

/**
 * A photo behind a dashboard or a section. `file`: a name of the library, 'asset:avondmeer', never an address. `veil`:
 * how strong the veil over it is, 0 to 90 percent; absent, every device measures that. `phone`: on a phone too.
 */
export interface Backdrop { file: string; veil?: number; focus: Focus; phone: boolean }

/** The photo of a room, on its card. `page`: absent is behind the page of the room too. */
export interface RoomPhoto { file: string; focus: Focus; page?: false }

/** Photos for the photo frame, by their names in the library. An album can be empty, and its name can still be ''. */
export interface Album { id: string; name: string; photos: string[] }

export type HeroValueRef = CapRef | { net: true };

/**
 * An own hero; at most LIMITS.heroStats stats. `nameText` and `lineText`: its name and the text of its line with values
 * in them; absent is `name` and the value of `line`.
 */
export interface HeroChoice { main: CapRef; line: CapRef | null; stats: HeroValueRef[]; name: string | null; nameText?: ValueText; lineText?: ValueText }

export interface SectionLayout {
  /** 'type:<kind>' for a section of the app, 'own:<id>' for an own one, 'hero:main' or 'hero:<dashboard-id>' for a hero. */
  id: string;
  kind: SectionLayoutKind | 'hero';
  column: Column;
  /** The owner's own; null follows the app. */
  name: string | null;
  icon: string | null;
  /** Always empty for the hero. */
  tiles: TileLayout[];
  /** Hero only; null is "Automatisch". */
  hero: HeroChoice | null;
  /** The room it was made of, or NO_ROOM: for its temperature, and for what comes into that room. */
  zone?: string;
  /** Only shown when all of these hold; never on the tile itself, never on the hero. */
  show?: ShowRule[];
  /** Only drawn on these screens, never on the hero; absent is every screen. */
  screens?: ScreenKind[];
  /** Width in a flowing grid; absent is 1 column. */
  span?: SectionSpan;
  /** Absent is framed; false draws the tiles directly on the page. */
  frame?: false;
  /** Absent shows the section heading; false hides it outside edit mode. */
  heading?: false;
  /** Drawn as one row that opens it as a pop-up, never on the hero; absent is drawn whole. `heading` stays beside it. */
  folded?: true;
  /** The title with values in it, never on the hero; absent is `name`, which stays beside it for when it cannot be read. */
  title?: ValueText;
  /** Absent shows what the heading counts or measures beside the title; false leaves it out. Never on the hero. */
  counter?: false;
  /** A photo behind its tiles, never on the hero; at most LIMITS.photoSections of a dashboard have one. */
  backdrop?: Backdrop;
  /** Its tiles stand on a floor plan; of an own section only, and the only one that is whole in a panel. */
  plan?: PlanView;
}

/** `sections` null: automatic (Overzicht only). The sections of one column stand in the order of the list. */
/** What the chart in the hero of a dashboard shows. */
export type HeroChart = 'battery' | 'solar' | 'solar-use';
export const HERO_CHARTS: readonly HeroChart[] = ['battery', 'solar', 'solar-use'];
/**
 * `chart`: the chart in its hero; absent is none, so dashboards from before stay as they were. `phoneSizes`: on the
 * automatic Overzicht only, the widths chosen on a phone per tile id, so that it stays automatic. `greeting`: what stands
 * above it, also on the automatic Overzicht; absent follows the Overzicht, and there it is the usual greeting. `inBar`:
 * false for a dashboard that only opens as a pop-up and is left out of the bar, never the Overzicht; absent is in it.
 * `backdrop`: the photo behind it, also on the automatic Overzicht; absent is the one behind all of them, when there is one.
 */
export interface DashboardLayout {
  id: string; name: string | null; icon: string | null; sections: SectionLayout[] | null;
  chart?: HeroChart; phoneSizes?: Record<string, TileSize>; arrangement?: BoardArrangement;
  greeting?: ValueText;
  inBar?: false;
  backdrop?: Backdrop;
}

/** Everything the owner arranged for one Homey. */
export interface HubLayout {
  /** In the order of the rail; always holds the Overzicht. */
  dashboards: DashboardLayout[];
  /** The device ids and flowRef ids the app knows: anything else on the hub is new. */
  known: string[];
  /** The last known name of every device, flow and value the layout refers to, for the notices. */
  names: Record<string, string>;
  /** The automatic Overzicht has a section per room; absent: per kind of device. */
  grouping?: 'zone';
  /** The screen with the rooms is hidden; absent: it is there. */
  rooms?: false;
  /** A room on the screen with the rooms opens as a pop-up; absent: as a page. */
  roomsOpen?: 'popup';
  /** The devices that a theme names, per theme id. */
  themeSlots?: Record<string, Slots>;
  /** The devices that the whole house names, whatever the theme. */
  houseSlots?: Slots;
  /** The photo behind every dashboard without one of its own, and behind the rooms. */
  backdrop?: Backdrop;
  /** Per room, by the id of its zone. */
  roomPhotos?: Record<string, RoomPhoto>;
  /** For the photo frame of a wall tablet: the house has them, a tablet chooses one. */
  albums?: Album[];
  /** How many decimals a value has wherever it is shown, by its valueRef; absent: as the app decides. */
  places?: Record<string, number>;
}

/** The limits of what is stored. */
export const LIMITS = { dashboards: 20, sectionsPerDashboard: 40, tilesPerDashboard: 1000, heroStats: 4, nameLength: 60, rules: 5, oneOf: 20, photoSections: 4, albums: 20, albumPhotos: 100, places: 500, mostPlaces: 4 } as const;

export const flowRef = (flowId: string): string => `flow:${flowId}`;
export const valueRef = (deviceId: string, capabilityId: string): string => `${deviceId}/${capabilityId}`;
export const heroSectionId = (dashboardId: string): string => (dashboardId === OVERVIEW_ID ? 'hero:main' : `hero:${dashboardId}`);
export const panelSectionId = (dashboardId: string): string => `own:panel:${dashboardId}`;

/** One automatic Overzicht; the app knows nothing yet. */
export function defaultHubLayout(): HubLayout {
  return { dashboards: [{ id: OVERVIEW_ID, name: null, icon: null, sections: null }], known: [], names: {} };
}
