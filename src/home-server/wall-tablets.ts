import type { HomeySnapshot } from '../homey/types';
import { defaultHubLayout, roomOfBoard, ROOMS_ID, type HubLayout } from '../layout/types';
import { hasRooms, roomIdOf } from '../rooms/zones';
import type { WallAction } from '../wall/message';

// From a flow on the hub to the page of a wall tablet: the pages say what they are, the app sends over their live
// streams, and a page says that it took what came. Nothing here goes through the door to a device away from home.

/** What the page of one stream says of itself. */
export interface WallReport {
  /** It has a rest screen: the wall tablet is on, and it is no phone. */
  rest: boolean;
  /** The page is in sight. */
  visible: boolean;
  /** Fully Kiosk lets it reach the screen. */
  fully: boolean;
  /** Which version of the messages it knows; 0: none. */
  cards: number;
}

export type { WallAction };

/**
 * Why it did not happen: it did not come; the page is of an older version; too much for this tablet; the device is no
 * longer paired; the device is no wall tablet; with all wall tablets, none took it; the house has no such dashboard; the
 * message has nothing to show; the tablet, or every wall tablet, may not view cameras; the hub has no such camera.
 */
export type WallFailure = 'not-arrived' | 'older' | 'too-many' | 'unpaired' | 'not-wall' | 'none-arrived' | 'unknown-board' | 'empty' | 'no-camera-access' | 'unknown-camera';
export type WallResult = { ok: true } | { ok: false; why: WallFailure };

/** The version of the messages a page has to know for this. */
const cardsFor = (action: WallAction): number => (action.do === 'camera' ? 2 : 1);

/** How long a page has to say that it took what came. */
export const WALL_ACK_MS = 5000;
/** How long the screen of a page that tries switching it off stays off, in seconds, before the app wakes it. */
export const WALL_TRY_S = 90;
/** Per tablet: this many shortly after each other, and this many a minute; a flow that runs in circles gets no more. */
export const WALL_LIMITS = { burst: 5, burstMs: 10_000, minute: 10 } as const;
const MINUTE_MS = 60_000;

export interface WallTabletsDeps {
  /** The live streams of the devices at home now. */
  streams(): readonly { id: string; deviceId: string }[];
  send(streamId: string, data: unknown): void;
  /** Whether the device is still paired at home. */
  paired(deviceId: string): boolean;
  /** Whether the device may view cameras. */
  mayViewCameras(deviceId: string): boolean;
  /** The device showed itself as a wall tablet: for the list in the flow cards. */
  seenAsWall?(deviceId: string): void;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** A fresh id for something that is sent. */
  id(): string;
}

/**
 * Whether a wall tablet can be sent to a dashboard: one the house has, or the screen with the rooms and a room with
 * devices, as the page shows them. Nobody arranged anything yet: the Overzicht alone. Before the hub answered nobody
 * knows of rooms, and the page looks for itself.
 */
export function knownBoard(layout: HubLayout | null, snapshot: HomeySnapshot | null, board: string): boolean {
  const house = layout ?? defaultHubLayout();
  if (house.dashboards.some((dashboard) => dashboard.id === board)) return true;
  const room = roomOfBoard(board);
  if ((board !== ROOMS_ID && room === null) || house.rooms === false) return false;
  if (!snapshot) return true;
  return hasRooms(snapshot) && (room === null || Object.values(snapshot.devices).some((device) => roomIdOf(device, snapshot) === room));
}

const isReport = (raw: unknown): raw is WallReport => {
  if (typeof raw !== 'object' || raw === null) return false;
  const { rest, visible, fully, cards } = raw as Record<string, unknown>;
  return typeof rest === 'boolean' && typeof visible === 'boolean' && typeof fully === 'boolean' && typeof cards === 'number' && Number.isInteger(cards) && cards >= 0 && cards < 1000;
};

export function createWallTablets(deps: WallTabletsDeps) {
  const reports = new Map<string, WallReport>();
  /** What is waiting for a page to say it came, by its id. */
  const waiting = new Map<string, { deviceIds: Set<string>; done: (took: boolean) => void }>();
  /** When something was sent to a device, for its limits. */
  const sentAt = new Map<string, number[]>();
  /** The wake of a trial, by its stream. */
  const trials = new Map<string, unknown>();

  const streamsOf = (deviceId: string) => deps.streams().filter((stream) => stream.deviceId === deviceId);
  const isWall = (report: WallReport | undefined): boolean => report !== undefined && report.rest && report.visible && report.cards > 0;
  /** Whether the page of a stream said it knows what this asks of it. */
  const knows = (streamId: string, action: WallAction): boolean => cardsFor(action) === 1 || (reports.get(streamId)?.cards ?? 0) >= cardsFor(action);

  /** The devices that are wall tablets now: a page with a rest screen in sight. */
  function walls(): string[] {
    const found = new Set<string>();
    for (const stream of deps.streams()) if (isWall(reports.get(stream.id))) found.add(stream.deviceId);
    return [...found];
  }

  /** Whether one more may go to the device now; counts it when it may. */
  function room(deviceId: string): boolean {
    const now = deps.now();
    const times = (sentAt.get(deviceId) ?? []).filter((at) => now - at < MINUTE_MS && now >= at);
    sentAt.set(deviceId, times);
    if (times.length >= WALL_LIMITS.minute || times.filter((at) => now - at < WALL_LIMITS.burstMs).length >= WALL_LIMITS.burst) return false;
    times.push(now);
    return true;
  }

  /**
   * Sends to every stream of these devices, or to these streams; settles with whether a page said it came. What only a
   * newer page knows goes only to the streams of a page that said it knows it.
   */
  function deliver(deviceIds: string[], action: WallAction, only?: string): Promise<boolean> {
    const id = deps.id();
    const wanted = new Set(deviceIds);
    const targets = deps.streams().filter((stream) => wanted.has(stream.deviceId) && (only === undefined || stream.id === only) && knows(stream.id, action));
    if (targets.length === 0) return Promise.resolve(false);
    return new Promise((resolve) => {
      const timer = deps.setTimeout(() => finish(false), WALL_ACK_MS);
      const finish = (took: boolean): void => {
        if (!waiting.delete(id)) return;
        deps.clearTimeout(timer);
        resolve(took);
      };
      waiting.set(id, { deviceIds: wanted, done: finish });
      for (const stream of targets) deps.send(stream.id, { id, ...action });
    });
  }

  /** Why a device did not take it, by what its pages said. */
  function whyNot(deviceId: string, action: WallAction): WallFailure {
    const said = streamsOf(deviceId).map((stream) => reports.get(stream.id));
    if (said.length === 0) return 'not-arrived';
    if (said.every((report) => report === undefined || report.cards < cardsFor(action))) return 'older';
    if (said.every((report) => report === undefined || !report.rest)) return 'not-wall';
    return 'not-arrived';
  }

  return {
    /** What the page of a stream says of itself; false when it is not taken. */
    report(streamId: string, raw: unknown): boolean {
      const stream = deps.streams().find((one) => one.id === streamId);
      if (!stream || !isReport(raw)) return false;
      const { rest, visible, fully, cards } = raw;
      const report = { rest, visible, fully, cards };
      reports.set(streamId, report);
      if (isWall(report)) deps.seenAsWall?.(stream.deviceId);
      return true;
    },
    /** The stream went. */
    drop(streamId: string): void {
      reports.delete(streamId);
      if (trials.has(streamId)) deps.clearTimeout(trials.get(streamId));
      trials.delete(streamId);
    },
    /**
     * A page tries whether its screen can be off: over this stream it is woken after the time of a trial, as a flow
     * would. It counts for no limit of the flows. Asked again, from then; false when it is not taken.
     */
    tryWake(streamId: string, seconds: unknown): boolean {
      const stream = deps.streams().find((one) => one.id === streamId);
      if (!stream || seconds !== WALL_TRY_S) return false;
      if (trials.has(streamId)) deps.clearTimeout(trials.get(streamId));
      trials.set(streamId, deps.setTimeout(() => {
        trials.delete(streamId);
        void deliver([stream.deviceId], { do: 'wake', try: true }, streamId);
      }, WALL_TRY_S * 1000));
      return true;
    },
    /** A page of the device says it took what was sent; false when nothing of that waits for this device. */
    ack(deviceId: string, id: string): boolean {
      const pending = waiting.get(id);
      if (!pending || !pending.deviceIds.has(deviceId)) return false;
      pending.done(true);
      return true;
    },
    walls,
    /** To one device, or to all wall tablets; settles when a page said it came, or why not. */
    async send(target: string, action: WallAction): Promise<WallResult> {
      // a camera never goes to a device that may not view it, and asking for that counts for no limit
      const sees = (deviceId: string): boolean => action.do !== 'camera' || deps.mayViewCameras(deviceId);
      if (target === 'all') {
        const found = walls();
        const seeing = found.filter(sees);
        if (found.length > 0 && seeing.length === 0) return { ok: false, why: 'no-camera-access' };
        // only a tablet with a page that knows it counts it for its limits
        const able = seeing.filter((deviceId) => streamsOf(deviceId).some((stream) => knows(stream.id, action)));
        if (seeing.length > 0 && able.length === 0) return { ok: false, why: 'older' };
        const open = able.filter((deviceId) => room(deviceId));
        return (await deliver(open, action)) ? { ok: true } : { ok: false, why: 'none-arrived' };
      }
      if (!deps.paired(target)) return { ok: false, why: 'unpaired' };
      if (!sees(target)) return { ok: false, why: 'no-camera-access' };
      if (!room(target)) return { ok: false, why: 'too-many' };
      return (await deliver([target], action)) ? { ok: true } : { ok: false, why: whyNot(target, action) };
    },
    /** Nothing waits any longer. */
    stop(): void {
      for (const pending of [...waiting.values()]) pending.done(false);
      for (const timer of trials.values()) deps.clearTimeout(timer);
      trials.clear();
    },
  };
}

export type WallTablets = ReturnType<typeof createWallTablets>;
