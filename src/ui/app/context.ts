import type { CameraImageData } from '../../controls/camera-image';
import type { Calendar } from '../../widgets/calendar';
import type { AppWidgetRow } from '../../widgets/app-widget-link';
import type { StoreClient } from '../../widgets/stores';
import type { FramePool } from '../../widgets/frame-pool';
import type { WidgetFile } from '../../widgets/widget-file';
import type { Faces } from '../../widgets/widget-library';
import type { FileLookup } from '../../files/resolve';
import type { FileSource } from '../../files/source';
import type { PopupTarget, TileSpec, WidgetTileSpec } from '../../dashboard/types';
import type { WidgetRight } from '../../homey/permissions';
import type { CapabilityValue, Route } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import type { SmartClock } from '../../smart/clock';
import type { Store } from '../../state/store';
import type { TemplatesContext } from '../../templates/source';
import type { FreePlaces } from '../../theme/css/free-places';
import type { Room, ShapeName } from '../../theme/shapes';
import type { InsideFound } from '../model/inside-check';
import type { MenuGroup } from '../parts/menu';
import type { SnackbarMessage } from '../parts/snackbar';
import type { OwnTrial } from '../tiles/own-widget';
import type { HistoryAccess } from './history';
import type { LiveHandle, LiveListener } from '../../widgets/app-live';
import type { ReadSource } from '../../widgets/live-reads';
import type { Weather } from '../../widgets/weather';
import type { EnergyPeriod, EnergyReport } from '../../widgets/energy';
import type { Variable } from '../../widgets/logic';
import type { Mood } from '../../widgets/moods';
import type { Person } from '../../widgets/people';
import type { Notice } from '../../widgets/timeline';

/** What the dashboard needs to know about the connection and the key's rights. */
export interface DashboardStatus { route: Route | null; canControl: boolean; canStartFlows: boolean; demo: boolean;
  /** This device may only use the dashboard, not arrange it; undefined is the same as true. */
  canArrange?: boolean;
  /** The app on the hub served this page: there is no key and no other address. */
  served?: boolean;
  /** Whether this device may view camera snapshots; undefined means not specified. */
  cameras?: boolean;
  /** The rights of widgets this page lacks; undefined is none. */
  missingWidgets?: readonly WidgetRight[];
  /** Kiosk mode on this device: no editing, no theme, no settings; undefined is off. */
  kiosk?: boolean;
  /** This device is set up as a wall tablet; undefined is no. */
  wall?: boolean }

/**
 * Camera snapshot access for tiles and detail panels. Served mode uses same-origin `<img>` URLs so
 * the hub CSP stays without `blob:`; direct API-key mode fetches bounded blobs and revokes object URLs.
 */
export interface CameraAccess {
  mode: 'served' | 'blob';
  allowed(): boolean;
  onAllowed(listener: (allowed: boolean) => void): () => void;
  paused(): boolean;
  /** The pictures stand still for a while, under a pop-up: no new ones, and no label that says so; absent is never. */
  still?(): boolean;
  /** Hears when standing still begins and ends. */
  onStill?(listener: () => void): () => void;
  fetchBlob?(
    deviceId: string,
    imageId: string,
    options?: { fresh?: boolean; priority?: 'normal' | 'high'; signal?: AbortSignal },
  ): Promise<CameraImageData>;
}

/**
 * Every action the interface can ask for. Parts always call them; whether there is a connection or a
 * right to act is decided by the app controller, which then sends or explains why not.
 */
export interface UiActions {
  toggle(spec: Extract<TileSpec, { kind: 'light' | 'switch' }>): void;
  slide(deviceId: string, capabilityId: string, value: number, final: boolean): void;
  press(deviceId: string, capabilityId: string, quiet?: boolean): void;
  setCapability(deviceId: string, capabilityId: string, value: CapabilityValue): void;
  /** A lock, a door or an alarm: after holding, or after the answer to a question. Nothing else leads there. */
  guard(deviceId: string, capabilityId: string, value: CapabilityValue): void;
  /** All these lamps on, or off. */
  lamps(deviceIds: readonly string[], on: boolean): void;
  /** The target of a thermostat so many steps up or down; tapping adds up. */
  nudge(deviceId: string, steps: number): void;
  /** A number of another device (an oven, a fridge, a humidity) to this value, within what the app allows; sent after the last tap. */
  aim(deviceId: string, capabilityId: string, value: number): void;
  startFlow(flowId: string, kind: 'flow' | 'advanced'): Promise<boolean>;
  openDevice(deviceId: string, tileId?: string): void;
}

/** A dashboard a widget can lead to. */
export interface BoardChoice { id: string; name: string; icon: string }

/** What widgets need of the app around them; absent where there are no widgets (the gallery, a test). */
export interface WidgetContext {
  /** The tile is only there to try out the widget that draws it: what hears that. */
  trial?: OwnTrial;
  /** The dashboards there are, and the screen with the rooms when it is shown. */
  boards(): BoardChoice[];
  openBoard(id: string): void;
  /** The own widgets of the open house. */
  own?(): WidgetFile[];
  /**
   * A page paired from outside: own widgets are placed and shared, and only changed at home; Who's home, and a Logic that
   * changes variables, are only set up at home.
   */
  ownAtHomeOnly?(): boolean;
  /** The latest version of the file of an own widget that the app on the hub knows; absent is the latest this page knows. */
  ownLatest?(): 1 | 2;
  /** On how many tiles the own widget with this id stands, on every dashboard together; also when the house no longer has it. */
  ownPlaced?(id: string): number;
  /** The widgets of other apps on the hub, through the app on the hub (a trial); absent without it. */
  apps?(): Promise<{ state: string; widgets: { ref: string; name: Partial<Record<'en' | 'nl', string>>; app: string }[] }>;
  /** What the list of the hub says of one widget of an app: its settings, devices and texts. */
  appRow?(ref: string): Promise<AppWidgetRow | undefined>;
  /** A request of such a widget to its own back end; null when it is refused. */
  appApi?(ref: string, method: string, path: string, body: unknown): Promise<{ status: number; body: unknown } | null>;
  /**
   * Where the page of such a widget is, for one tile: absent where the app on the hub passes it on under this page's own
   * address. `update` when the app on the hub cannot pass on widgets yet, `wait` while that is not known.
   */
  appPage?(ref: string, instanceId: string): string | 'update' | 'wait' | null;
  /** Hears when what appPage says may have changed. */
  onAppPage?(listener: () => void): () => void;
  /** The weather of the hub, shared by every tile and the rest screen. */
  weather?: ReadSource<Weather>;
  /** The calendars the app on the hub reads, shared by every calendar widget. */
  calendar?: ReadSource<Calendar>;
  /** Opens the window of a calendar widget, with the days ahead. */
  openCalendar?(spec: WidgetTileSpec): void;
  /** Opens the window of a maintenance widget, with the whole list. */
  openCare?(spec: WidgetTileSpec): void;
  /** Opens the window of a chart widget: its values large, with a choice of period that is not kept. */
  openChart?(spec: WidgetTileSpec): void;
  /**
   * Sets a mood. Held, it was asked for on purpose; a tap reads the mood afresh first and asks when it sets something
   * guarded. True once it is set; false when it was not, or the question was not answered with yes.
   */
  setMood?(mood: Mood, how: { held: boolean }): Promise<boolean>;
  /** Opens the window of a moods widget, with all its moods. */
  openMoods?(spec: WidgetTileSpec): void;
  /** Changes a variable of Logic to a value of its own kind; true once the hub has it. */
  setVariable?(variable: Variable, value: boolean | number): Promise<boolean>;
  /** Asks for a new number for a variable in a small window: the number after Done, null otherwise. */
  askNumber?(variable: Variable): Promise<number | null>;
  /** Opens the window of a Logic widget, with all its variables. */
  openLogic?(spec: WidgetTileSpec): void;
  /** Opens the window with everyone of a Who's home widget. */
  openPeople?(spec: WidgetTileSpec): void;
  /** Opens the window of a timeline, with the last fifty notifications. */
  openTimeline?(spec: WidgetTileSpec): void;
  /** A period of Homey Energy, shared likewise. */
  energy?(period: EnergyPeriod): ReadSource<EnergyReport>;
  /** The moods, the variables of Logic, who is home and the timeline of the hub, each shared by every widget that shows it. */
  moods?: ReadSource<Mood[]>;
  variables?: ReadSource<Variable[]>;
  people?: ReadSource<Person[]>;
  timeline?: ReadSource<Notice[]>;
  /** The live news of the app of such a widget; absent where there is none. */
  live?(ref: string, listener: LiveListener): LiveHandle;
  /** The rest screen lies over the page: nobody sees a widget; absent is no. */
  resting?(): boolean;
  /** Hears when the rest screen comes and goes. */
  onResting?(listener: () => void): () => void;
  /** This screen does not start the own widget with this id, because of where it is from; without an id, one that is still to come in. Absent is no. */
  held?(id?: string): boolean;
  /** The page was opened with #veilig: own widgets stay off. */
  safe?(): boolean;
  /** Which widget draws a kind of tile, as was chosen for the whole house. Absent is none. */
  faces?(): Faces;
  /** Widgets draw no tiles on this screen, wherever they are from. Absent is no. */
  facesHeld?(): boolean;
  /** Whether the house can keep which widget draws a kind of tile. Absent is no. */
  canDraw?(): boolean;
  /** Hands out the places for widgets that draw a tile; without it none of them does. */
  pool?: FramePool;
  /** The question of the dashboard for something dangerous a widget wants; true when it was answered yes. */
  ask?(deviceId: string, capabilityId: string, value: CapabilityValue, widgetName: string): Promise<boolean>;
  /** What widgets keep, each in a store of its own; absent where nothing can be kept. */
  stores?: StoreClient;
  /** What a List widget needs of the app; absent where there is none. */
  lists?: ListAccess;
  /** Somebody is busy in a widget, whose own page hears the touches: that puts off the rest screen as a touch beside it does. Absent where there is none. */
  used?(): void;
}

/** The windows, menus and messages of a List widget. */
export interface ListAccess {
  /** The window with the whole list; `done`: with what was ticked off unfolded. */
  open(spec: WidgetTileSpec, how?: { done?: boolean }): void;
  /** A menu over everything, at an element; the id that was chosen, or null. */
  menu(anchor: HTMLElement, label: string, groups: MenuGroup[]): Promise<string | null>;
  tell(message: SnackbarMessage): void;
  /** Arranging, with the settings of this widget open; absent where that cannot be. */
  settings?(spec: WidgetTileSpec): void;
}

/** What own CSS draws itself on this page, and what came of it. */
export interface BoxContext {
  free: FreePlaces;
  /** The version of the CSS of the theme that is shown; 0 without. */
  version: number;
  /** Another key is another text, so what was measured before no longer counts. */
  cssKey: string;
  /** The CSS of the house, or written on this page. Someone else’s stays theirs once it was allowed: text of it that cannot be read is drawn the plain way. */
  house: boolean;
  /** Only what is cheap to draw: no filters, no glass, no motion that goes on. */
  calm: boolean;
  /** A dashed line around every box, while the editor asks for it. */
  boxes: boolean;
  /** Kinds of tiles, and the hero, that fell back to the plain drawing, by the key they were measured under; for text that cannot be read only in the colours of now. */
  fell: ReadonlySet<string>;
  /** A tile tells what measuring its inside found, with its kind; the hero does the same, as `hero`. What it tells of text holds for the colours of now: in others the text has to be measured again. */
  report(key: string, kind: string, found: InsideFound): void;
}

/** The files of the house: photos, fonts and icons of one's own. */
export interface FilesContext {
  /** What stands behind a name; nothing in the safe look. */
  find: FileLookup;
  /** Where they come from, for whoever adds, changes or lists them. */
  source: FileSource;
  /** Another number as soon as any answer can be another one; every tile is drawn anew then. */
  version(): number;
}

/** The windows a tile can open with a section, a whole dashboard or a room in them. */
export interface PopupContext {
  /** What is in the window, by name; null when it is no longer there. */
  name(target: PopupTarget): string | null;
  open(target: PopupTarget): void;
  /** Whether a room opens in one from the page with the rooms, as was chosen there; absent: as a page. */
  rooms?(): boolean;
}

/** What the theme that is shown chose for tiles besides its values: icons from the files, a shape, and letters. */
export interface StyleContext {
  /** The files that stand for an icon, by its name: which one, and whether it keeps its own colours. */
  iconFiles: Readonly<Record<string, { file: string; colours: boolean }>>;
  /**
   * What a tile is cut to: the room for text in it, and the address of its mask where it is a drawing; null leaves a tile as it
   * is. With the `name` of an ordinary shape a tile finds the best room in it for what it shows itself.
   */
  shape: { room: Room; mask: string | null; name?: ShapeName } | null;
  /** What lies behind an icon is cut to, where that is a drawing: the address of its mask, for on and for off. An ordinary shape is a value of the theme. */
  iconShape?: { off: string | null; on: string | null };
  /** Which of those drawings came from somebody else: none of them lies behind an icon that says a real state. Absent for neither. */
  iconOther?: { off: boolean; on: boolean };
  /** Somebody chose a shape for what lies behind an icon, a drawing or an ordinary one. Absent for no. */
  iconChosen?: boolean;
  /** Letters that come out of a file. */
  ownLetters: boolean;
  /** Everything is as the app has it, as with high contrast: also an icon that was chosen for one tile is not shown. Absent for no. */
  plain?: boolean;
}

/** Floor plans shown as a list on this device. Absent where there is no app around it: then a plan is drawn. */
export interface PlanContext {
  asList(sectionId: string): boolean;
  setList(sectionId: string, on: boolean): void;
  /** Nothing on them moves by itself now, as at night on a wall tablet. Absent is no. */
  calm?: boolean;
}

/** What every tile and panel gets: the live state, the texts, the actions and the status. */
export interface UiContext {
  widgets?: WidgetContext;
  camera?: CameraAccess;
  /** Absent where no own CSS draws a tile (the gallery, a test): then every tile is drawn the plain way. */
  box?: BoxContext;
  /** Absent where nothing can open in a window. */
  popups?: PopupContext;
  /** Absent where there is no app around it (the gallery, a test); an app without files has an empty source. */
  files?: FilesContext;
  /** What a tile is drawn with; absent where nobody gives it: then every tile is the plain one. */
  templates?: TemplatesContext;
  /** What the theme chose besides its values; absent is nothing. */
  style?: StyleContext;
  plans?: PlanContext;
  /** What this screen is, for how large a photo has to be; absent is neither. */
  screen?: { wall: boolean; phone: boolean };
  store: Store; t: Translate; actions: UiActions; status(): DashboardStatus;
  /** What a lock, a door or an alarm was told and did not answer yet. */
  busy(deviceId: string): { capabilityId: string; value: CapabilityValue } | null;
  /** History of the hub; without it there are no charts. */
  history?: HistoryAccess;
  /** When tiles and sections are shown and how they are coloured at a limit; without it everything is always shown. */
  smart?: SmartClock;
  /** The names kept of devices and values, for what is said of one that is gone. */
  names?(): Readonly<Record<string, string>>;
}
