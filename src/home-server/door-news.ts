// The live news of apps for pages away from home. A page there cannot keep a line open through the cloud, so it asks now
// and then; what came in the meantime waits for it, per tab, with a cursor the page gives back to say what it has. What
// does not fit, or waits too long, is left out, and the page hears that its app has a gap, so that app's widgets begin
// anew, as at home when a stream falls behind. Streams nobody asks for any more are let go by the door itself.
import type { Want } from './app-live';

export const DOOR_NEWS = {
  /** Tabs of one device that have news waiting at the same time. */
  perDevice: 4,
  /** What waits for one tab at most, in bytes, as a stream at home may fall behind. */
  bytes: 256 * 1024,
  /** How long news waits for its tab. */
  keepMs: 30_000,
  /** A tab that did not ask for this long is let go. */
  idleMs: 60_000,
} as const;

export interface DoorNewsItem { app: string; event: string; data: unknown }
/** `reset`: the door does not know the cursor (the app started anew, or the tab was let go): tell what you listen to, and every widget begins anew. */
export interface DoorNewsAnswer { cursor: string; news: DoorNewsItem[]; gaps: string[]; reset?: true }

/** The part of the live news of the hub the door uses. */
export interface DoorNewsLive {
  want(stream: string, list: Want[]): void;
  drop(stream: string): void;
  subscribe(listener: (streams: string[], event: 'app-event' | 'app-gap', text: string, app: string) => void): () => void;
}

export interface DoorNewsDeps {
  live: DoorNewsLive;
  /** Tells one start of the app from the next: a cursor of another start is not known. */
  boot: string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/** News that waits, or the gap of an app (`item` null). */
interface Entry { seq: number; at: number; app: string; item: DoorNewsItem | null; size: number }
interface Stream { id: string; device: string; epoch: number; seq: number; told: string | null; asked: number; entries: Entry[]; bytes: number }

const PREFIX = 'door:';
const CURSOR = /^([^.]{1,40})\.(\d{1,15})\.(\d{1,15})$/;
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

export function createDoorNews(deps: DoorNewsDeps) {
  const streams = new Map<string, Stream>();
  /** Counts the streams made since the start, so a cursor of a stream that was let go is not taken for one of the next. */
  let epochs = 0;
  let timer: unknown = null;

  const cursorOf = (stream: Stream): string => `${deps.boot}.${stream.epoch}.${stream.seq}`;

  function gap(stream: Stream, app: string): void {
    if (stream.entries.some((entry) => entry.item === null && entry.app === app)) return;
    stream.seq += 1;
    stream.entries.push({ seq: stream.seq, at: deps.now(), app, item: null, size: 0 });
  }

  /** News that waited too long, or the oldest while there is too much, makes way for a gap of its app. */
  function trim(stream: Stream): void {
    const oldest = deps.now() - DOOR_NEWS.keepMs;
    const gone = new Set<string>();
    stream.entries = stream.entries.filter((entry) => {
      if (entry.item === null || (entry.at >= oldest && stream.bytes <= DOOR_NEWS.bytes)) return true;
      stream.bytes -= entry.size;
      gone.add(entry.app);
      return false;
    });
    for (const app of gone) gap(stream, app);
  }

  function release(stream: Stream): void {
    streams.delete(stream.id);
    deps.live.drop(stream.id);
  }

  function sweep(): void {
    timer = null;
    const now = deps.now();
    for (const stream of [...streams.values()]) if (now - stream.asked >= DOOR_NEWS.idleMs) release(stream);
    schedule();
  }

  function schedule(): void {
    if (timer !== null) deps.clearTimeout(timer);
    timer = null;
    if (streams.size === 0) return;
    const soonest = Math.min(...[...streams.values()].map((stream) => stream.asked));
    timer = deps.setTimeout(sweep, Math.max(0, soonest + DOOR_NEWS.idleMs - deps.now()));
  }

  function streamOf(device: string, page: string): Stream {
    const id = `${PREFIX}${device}:${page}`;
    const found = streams.get(id);
    if (found) return found;
    const own = [...streams.values()].filter((stream) => stream.device === device);
    if (own.length >= DOOR_NEWS.perDevice) release(own.reduce((a, b) => (b.asked < a.asked ? b : a)));
    epochs += 1;
    const made: Stream = { id, device, epoch: epochs, seq: 0, told: null, asked: deps.now(), entries: [], bytes: 0 };
    streams.set(id, made);
    return made;
  }

  /** Whether a cursor is one this stream gave: of this start, of this stream, and not from the future; null when there is none. */
  function seqOf(stream: Stream, since: unknown): number | 'unknown' | null {
    if (since === undefined || since === null) return null;
    const match = typeof since === 'string' ? CURSOR.exec(since) : null;
    if (!match || match[1] !== deps.boot || Number(match[2]) !== stream.epoch || Number(match[3]) > stream.seq) return 'unknown';
    return Number(match[3]);
  }

  const stopListening = deps.live.subscribe((ids, event, text, app) => {
    const mine = ids.flatMap((id) => (id.startsWith(PREFIX) && streams.has(id) ? [streams.get(id)!] : []));
    if (mine.length === 0) return;
    if (event === 'app-gap') {
      for (const stream of mine) gap(stream, app);
      return;
    }
    let item: DoorNewsItem;
    try {
      const read: unknown = JSON.parse(text);
      if (!isRecord(read) || typeof read['event'] !== 'string') return;
      item = { app, event: read['event'], data: read['data'] };
    } catch {
      return;
    }
    const size = new TextEncoder().encode(text).length;
    for (const stream of mine) {
      stream.seq += 1;
      stream.entries.push({ seq: stream.seq, at: deps.now(), app, item, size });
      stream.bytes += size;
      trim(stream);
    }
  });

  return {
    /**
     * What one tab of a device has waiting since its cursor, after it said what it listens to (null: as before). A cursor
     * the door does not know empties what waits and says so.
     */
    ask(device: string, page: string, wants: Want[] | null, since: unknown): DoorNewsAnswer {
      const stream = streamOf(device, page);
      stream.asked = deps.now();
      schedule();
      if (wants !== null) {
        const told = JSON.stringify(wants);
        if (told !== stream.told) {
          stream.told = told;
          deps.live.want(stream.id, wants);
        }
      }
      trim(stream);
      const seq = seqOf(stream, since);
      if (seq === 'unknown') {
        stream.entries = [];
        stream.bytes = 0;
        return { cursor: cursorOf(stream), news: [], gaps: [], reset: true };
      }
      if (seq !== null) {
        stream.entries = stream.entries.filter((entry) => entry.seq > seq);
        stream.bytes = stream.entries.reduce((sum, entry) => sum + entry.size, 0);
      }
      return {
        cursor: cursorOf(stream),
        news: stream.entries.flatMap((entry) => (entry.item ? [entry.item] : [])),
        gaps: stream.entries.flatMap((entry) => (entry.item ? [] : [entry.app])),
      };
    },
    /** A device that is no longer paired: all its tabs go. */
    dropDevice(device: string): void {
      for (const stream of [...streams.values()]) if (stream.device === device) release(stream);
      schedule();
    },
    stop(): void {
      stopListening();
      for (const stream of [...streams.values()]) release(stream);
      schedule();
    },
  };
}

export type DoorNews = ReturnType<typeof createDoorNews>;
