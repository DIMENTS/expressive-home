import type { CameraImageData } from '../../controls/camera-image';
import type { Calendar } from '../../widgets/calendar';
import type { AppWidgetRow } from '../../widgets/app-widget-link';
import type { WidgetFile } from '../../widgets/widget-file';
import type { TileSpec, WidgetTileSpec } from '../../dashboard/types';
import type { WidgetRight } from '../../homey/permissions';
import type { CapabilityValue, Route } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import type { SmartClock } from '../../smart/clock';
import type { Store } from '../../state/store';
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
  kiosk?: boolean }

/**
 * Camera snapshot access for tiles and detail panels. Served mode uses same-origin `<img>` URLs so
 * the hub CSP stays without `blob:`; direct API-key mode fetches bounded blobs and revokes object URLs.
 */
export interface CameraAccess {
  mode: 'served' | 'blob';
  allowed(): boolean;
  onAllowed(listener: (allowed: boolean) => void): () => void;
  paused(): boolean;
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
  /** The page was opened with #veilig: own widgets stay off. */
  safe?(): boolean;
  /** The question of the dashboard for something dangerous a widget wants; true when it was answered yes. */
  ask?(deviceId: string, capabilityId: string, value: CapabilityValue, widgetName: string): Promise<boolean>;
}

/** What every tile and panel gets: the live state, the texts, the actions and the status. */
export interface UiContext {
  widgets?: WidgetContext;
  camera?: CameraAccess;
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
