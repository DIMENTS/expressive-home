// Live news of apps on the hub for their widgets on a page away from home. Such a page has no open line with the app on
// the hub, so it asks the door now and then, while a widget listens and the page is seen, with the cursor of what it has.
// What the widgets listen to is told only when it changed (the hub is asked for its list of widgets each time it is told).
// A gap of an app, a cursor the door no longer knows, or a long silence makes the widgets of that app begin anew, spread
// over a few seconds, as at home.
import { LIVE_TIMES, liveAppOf, wantsOf, type LiveHandle, type LiveListener } from './app-live';

export const AWAY_LIVE = {
  /** How often a page that is seen asks for news while a widget listens. */
  pollMs: 5_000,
} as const;

export interface AwayLiveDeps {
  /** What this tab is called at the door: made once per page. */
  page: string;
  /** One question for news to the door; it fails when there is no answer. */
  ask(body: Record<string, unknown>): Promise<unknown>;
  visible(): boolean;
  onVisible(fn: () => void): () => void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  now(): number;
  /** A number from 0 up to 1. */
  random(): number;
}

interface Entry { ref: string; app: string; listener: LiveListener; restart: unknown }
interface Answer { cursor: string; news: { app: string; event: string; data: unknown }[]; gaps: string[]; reset: boolean }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function answerOf(raw: unknown): Answer | null {
  if (!isRecord(raw) || typeof raw['cursor'] !== 'string' || raw['cursor'].length > 100 || !Array.isArray(raw['news']) || !Array.isArray(raw['gaps'])) return null;
  return {
    cursor: raw['cursor'],
    news: raw['news'].flatMap((item) => (isRecord(item) && typeof item['app'] === 'string' && typeof item['event'] === 'string' ? [{ app: item['app'], event: item['event'], data: item['data'] }] : [])),
    gaps: raw['gaps'].filter((app): app is string => typeof app === 'string'),
    reset: raw['reset'] === true,
  };
}

export function createAwayLive(deps: AwayLiveDeps) {
  const entries = new Set<Entry>();
  let cursor: string | null = null;
  /** What the door was last told, as text; null when it may not know it. */
  let told: string | null = null;
  let timer: unknown = null;
  let asking = false;
  let again = false;
  let tries = 0;
  /** When the door last answered while somebody listened; null when nobody did. */
  let lastAnswer: number | null = null;

  function schedule(ms: number): void {
    if (timer !== null) deps.clearTimeout(timer);
    timer = deps.setTimeout(() => { timer = null; void ask(); }, ms);
  }

  function restartLater(entry: Entry): void {
    if (entry.restart !== null) return;
    entry.restart = deps.setTimeout(() => {
      entry.restart = null;
      if (entries.has(entry)) entry.listener.restart();
    }, Math.floor(deps.random() * LIVE_TIMES.spreadMs));
  }

  async function ask(): Promise<void> {
    if (asking) { again = true; return; }
    const wants = wantsOf(entries);
    const text = JSON.stringify(wants);
    const tell = text !== (told ?? '[]');
    // nothing to listen to and nothing to tell: nothing is asked until a widget listens again
    if (wants.length === 0 && !tell) { lastAnswer = null; return; }
    if (!deps.visible()) return;
    asking = true;
    let next: number = AWAY_LIVE.pollMs;
    try {
      const answer = answerOf(await deps.ask({ page: deps.page, ...(cursor !== null ? { since: cursor } : {}), ...(tell ? { wants } : {}) }));
      if (!answer) throw new Error('Not an answer with news');
      tries = 0;
      // a long silence may have missed news: everything begins anew
      const silent = lastAnswer !== null && deps.now() - lastAnswer > LIVE_TIMES.restartAfterMs;
      lastAnswer = deps.now();
      cursor = answer.cursor;
      if (tell) told = text;
      if (answer.reset) told = null;
      for (const entry of [...entries]) if (silent || answer.reset || answer.gaps.includes(entry.app)) restartLater(entry);
      for (const { app, event, data } of answer.news) {
        for (const entry of [...entries]) if (entry.app === app && entry.listener.names().includes(event)) entry.listener.news(event, data);
      }
    } catch {
      next = LIVE_TIMES.retryMs[Math.min(tries, LIVE_TIMES.retryMs.length - 1)]!;
      tries += 1;
    } finally {
      asking = false;
    }
    if (again) {
      again = false;
      next = LIVE_TIMES.sendMs;
    }
    schedule(next);
  }

  deps.onVisible(() => schedule(0));

  return {
    listen(ref: string, listener: LiveListener): LiveHandle {
      const app = liveAppOf(ref);
      if (app === undefined) return { changed: () => {}, stop: () => {} };
      const entry: Entry = { ref, app, listener, restart: null };
      entries.add(entry);
      return {
        changed: () => { if (entries.has(entry)) schedule(LIVE_TIMES.sendMs); },
        stop: () => {
          if (!entries.delete(entry)) return;
          if (entry.restart !== null) deps.clearTimeout(entry.restart);
          entry.restart = null;
          schedule(LIVE_TIMES.sendMs);
        },
      };
    },
  };
}

export type AwayLive = ReturnType<typeof createAwayLive>;
