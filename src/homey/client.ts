import type { CapabilityValue, Device, Flow, FlowAccess, HomeySnapshot, Route, Zone } from './types';
import type { CameraImageData } from '../controls/camera-image';
import type { EnergyPeriod } from '../widgets/energy';

export type ClientEvent =
  | { type: 'capability'; deviceId: string; capabilityId: string; value: CapabilityValue; at: string | null }
  | { type: 'device'; device: Device }
  | { type: 'deviceRemoved'; deviceId: string }
  | { type: 'cameraImage'; deviceId: string; imageId: string; lastUpdated: string }
  | { type: 'route'; route: Route | null }
  /** The rooms and the flows as they are now; a change of them is not reported live, only read again. */
  | { type: 'structure'; zones: Record<string, Zone>; flows: Flow[] }
  /** What may be done as it is now: the app on the hub got a key for flows, or lost it. */
  | { type: 'scopes'; scopes: string[]; flowAccess?: FlowAccess }
  /** The hub reported a local address the adapter did not know yet; worth saving for the next start. */
  | { type: 'localAddress'; address: string }
  | { type: 'authError' };

export type ConnectionFailure = 'unreachable' | 'auth' | 'homey-id-unknown';

export class ConnectionError extends Error {
  constructor(readonly failure: ConnectionFailure) {
    super(failure);
    this.name = 'ConnectionError';
  }
}

/** A capability of a device whose history Insights keeps. */
export interface HistoryRef { deviceId: string; capabilityId: string }
export type HistoryPeriod = 'lastHour' | 'today' | 'last24Hours' | 'last7Days' | 'last31Days' | 'year';

/** The app on the hub does not know what was asked yet: it should be updated. */
export class UpdateNeededError extends Error {
  constructor() {
    super('update');
    this.name = 'UpdateNeededError';
  }
}
/** `at` in milliseconds since 1970. */
export interface HistoryPoint { at: number; value: number }
/** A log with history of a value of a device: kept by the hub itself, or recorded by the app on the hub. */
export interface HistorySource extends HistoryRef { log: string; kind: 'device' | 'recorded'; type: 'number' | 'boolean' }
/** The points of a log over a period, oldest first; null is a point without a measurement. Times in milliseconds. */
export interface HistorySeries { start: number; end: number; step: number; updatesIn: number | null; points: { at: number; value: number | null }[] }
/** The last changes of a yes/no log, oldest first; the hub keeps a fixed number of them, whatever the period. */
export interface HistorySwitches { changes: { at: number; on: boolean }[] }

/** The single seam to a Homey hub; the real and the mock client both implement it. */
export interface HomeyClient {
  connect(): Promise<HomeySnapshot>;
  setCapability(deviceId: string, capabilityId: string, value: CapabilityValue): Promise<void>;
  startFlow(flow: Pick<Flow, 'id' | 'kind'>): Promise<void>;
  /**
   * The logs with history: those of devices, and those the app on the hub records for one of `known`;
   * [] without the right (403).
   */
  listHistory(known?: readonly HistoryRef[]): Promise<HistorySource[]>;
  /** The points of a log over a period, with gaps; null without the right, when the log does not exist or has no points. */
  readSeries(source: HistorySource, period: HistoryPeriod): Promise<HistorySeries | null>;
  /** The last changes of a yes/no log; null without the right or when the log does not exist. */
  readSwitches(source: HistorySource): Promise<HistorySwitches | null>;
  /** What the hub answers about its history, as it is; only to measure what it has. */
  rawHistory?: { logs(): Promise<unknown>; entries(id: string, resolution: string | null): Promise<unknown> };
  /** Only for measuring weather, energy and what the new widgets read: read-only operations of a few managers, and news of a manager by name. */
  rawManagers?: {
    call(manager: 'sessions' | 'weather' | 'energy' | 'geolocation' | 'moods' | 'logic' | 'users' | 'presence' | 'notifications', operation: string, args?: Record<string, unknown>): Promise<unknown>;
    logs(): Promise<unknown>;
    listen(uri: string, onEvent: (event: string) => void): Promise<() => void>;
  };
  /** The weather of the hub, as it gives it; it throws with a status (403: the key may not) when it cannot be read. */
  readWeather?(): Promise<unknown>;
  /** The calendars the app on the hub reads; only through the app at home, absent elsewhere. */
  readCalendar?(): Promise<unknown>;
  /** Whether an app is on the hub; false when that cannot be asked. */
  appInstalled?(app: string): Promise<boolean>;
  /** The report of Homey Energy for the period that holds now, in the time zone of the hub; it throws as above. */
  readEnergy?(period: EnergyPeriod, timeZone: string): Promise<unknown>;
  /** The rooms and the flows as they are now; null when they could not be read. */
  readStructure?(): Promise<{ zones: Record<string, Zone>; flows: Flow[] } | null>;
  /** The moods of the hub, read fresh; it throws with a status (403: the key may not, 404: the hub has none) when they cannot be read. */
  readMoods?(): Promise<unknown>;
  /** One mood, read fresh: just before it is set, to know what it touches. It throws as above. */
  readMood?(id: string): Promise<unknown>;
  /** Sets a mood; `confirmed` when the owner was asked or held it down. It throws as above. */
  setMood?(id: string, confirmed?: boolean): Promise<void>;
  /** The variables of Logic, read fresh; it throws as above. */
  readVariables?(): Promise<unknown>;
  /** Changes the value of a yes/no or number variable, and nothing else of it. It throws as above. */
  setVariable?(id: string, value: boolean | number): Promise<void>;
  /** Who is home: the users of the hub, read fresh. It throws as above. */
  readPeople?(): Promise<unknown>;
  /** The notifications of the hub's timeline, read fresh. It throws as above. */
  readTimeline?(): Promise<unknown>;
  /** Who can send notifications. It throws as above. */
  readTimelineOwners?(): Promise<unknown>;
  /** Reads a validated camera still image; present only when the client supports cameras. */
  readCameraImage?(deviceId: string, imageId: string, options?: { fresh?: boolean; priority?: 'normal' | 'high'; signal?: AbortSignal }): Promise<CameraImageData>;
  /** Internal upstream URL lookup for server-side camera proxying; never exposed on Device objects. */
  cameraImageUrl?(deviceId: string, imageId: string): string | null;
  subscribe(listener: (event: ClientEvent) => void): () => void;
  disconnect(): void;
}
