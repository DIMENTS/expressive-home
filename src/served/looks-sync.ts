import { applyLookOps, type LookOp } from '../theme/look-ops';
import { normalizeLooksDoc, type LooksDoc } from '../theme/looks-doc';
import { RequestError, type LinkEvents } from './link';

/** A change that did not reach the hub is tried again after this long, and when the stream is back. */
export const LOOKS_RETRY_MS = 5000;
/** What the hub takes at once. */
const BATCH = 20;
/** What can make the looks larger than they may be: a theme, its CSS, and what follows something; taking one of these away never does. */
const grows = (op: LookOp): boolean =>
  'save' in op || ('css' in op && op.css.text !== null) || ('liveTheme' in op && op.liveTheme.live !== null) || ('liveHouse' in op && Boolean(op.liveHouse?.seed || op.liveHouse?.south));

/** The changes without those that can make the looks too large, and without what came along with a theme among them: it would change by half. */
function withoutGrowth(ops: readonly LookOp[]): LookOp[] {
  const dropped = new Set<string>();
  return ops.filter((op) => {
    if ('save' in op) dropped.add(op.save.id);
    const along = 'css' in op ? op.css.id : 'liveTheme' in op ? op.liveTheme.id : null;
    return !grows(op) && !(along !== null && dropped.has(along));
  });
}

interface LinkLike {
  on<K extends keyof LinkEvents>(type: K, listener: (value: LinkEvents[K]) => void): () => void;
  request(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<unknown>;
}

export interface LooksSyncDeps {
  link: LinkLike;
  /** What the hub has, with the changes that still wait on top; a rescue comes with it. */
  adopt(doc: LooksDoc): void;
  /** A change was refused: this device may only use the dashboard. */
  refused(): void;
  /** A theme, or what follows something, was not kept: all of them together would be too big. */
  tooBig?(): void;
  /** A page away from home: CSS that waits is shown with the origin the hub will give it, not the one this page says. */
  away?: boolean;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

/**
 * The looks of the house on a served device: read when the hub has news, changes sent in order. A change is shown at once
 * and waits while the hub cannot be reached; whatever the hub sends meanwhile is shown with the waiting changes on top.
 */
export function createLooksSync(deps: LooksSyncDeps) {
  let known = -1;
  /** The number of rescues of what was shown last. */
  let rescues = -1;
  /** Goes up when the app on the hub began anew: what was asked of the one before says nothing any more. */
  let era = 0;
  let queue: LookOp[] = [];
  /** Who waits for word of the changes that it sent; `ops`: those that nothing was heard of yet. */
  const asking = new Set<{ ops: Set<LookOp>; kept: boolean; tell(kept: boolean): void }>();
  let sending = false;
  let reading = false;
  /** News came while the looks were being read: they are read once more after that. */
  let again = false;
  let retry: unknown = null;

  const show = (doc: LooksDoc): void => {
    // overtaken by a newer answer; a rescue that was not seen yet always counts
    if (doc.revision < known && doc.rescue <= rescues) return;
    known = doc.revision;
    rescues = doc.rescue;
    deps.adopt(queue.length > 0 ? applyLookOps(doc, queue, { away: deps.away === true }) : doc);
  };

  async function read(): Promise<void> {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    try {
      do {
        again = false;
        const asked = era;
        try {
          const doc = normalizeLooksDoc(await deps.link.request('GET', 'api/looks'));
          if (asked === era) show(doc);
        } catch {
          // the next news, or the stream coming back, reads again
        }
      } while (again);
    } finally {
      reading = false;
    }
  }

  /** These changes are over: the hub has them, or they were dropped. */
  function over(ops: readonly LookOp[], kept: boolean): void {
    for (const one of [...asking]) {
      for (const op of ops) if (one.ops.delete(op) && !kept) one.kept = false;
      if (one.ops.size > 0) continue;
      asking.delete(one);
      one.tell(one.kept);
    }
  }

  function later(): void {
    if (retry !== null) return;
    retry = deps.setTimeout(() => { retry = null; void flush(); }, LOOKS_RETRY_MS);
  }

  async function flush(): Promise<void> {
    if (sending || queue.length === 0) return;
    sending = true;
    // the mark of a theme taken in goes on its own: a hub of 1.3 refuses an operation it does not know, and with it the batch
    const alone = (op: LookOp): boolean => 'takenIn' in op;
    const until = queue.findIndex((op, at) => at > 0 && alone(op));
    const batch = alone(queue[0]!) ? queue.slice(0, 1) : queue.slice(0, Math.min(BATCH, until < 0 ? BATCH : until));
    const asked = era;
    try {
      const doc = normalizeLooksDoc(await deps.link.request('POST', 'api/looks', { ops: batch }));
      queue = queue.slice(batch.length);
      if (asked === era) show(doc);
      over(batch, true);
    } catch (error) {
      if (error instanceof RequestError && error.status === 413) {
        // all together would be too big: what of this batch can make it so is dropped and told, the rest goes again.
        // With nothing of the kind in it the whole batch goes: the same answer would come again and again
        const rest = withoutGrowth(batch);
        const again = rest.length < batch.length ? rest : [];
        queue = [...again, ...queue.slice(batch.length)];
        deps.tooBig?.();
        sending = false;
        await read();
        over(batch.filter((op) => !again.includes(op)), false);
        void flush();
        return;
      }
      if (error instanceof RequestError && (error.status === 403 || error.status === 400)) {
        // refused: what waits is dropped and what the hub has is shown
        const dropped = error.status === 403 ? queue : batch;
        queue = queue.slice(dropped.length);
        if (error.status === 403) deps.refused();
        sending = false;
        await read();
        over(dropped, false);
        return;
      }
      later();
      return;
    } finally {
      sending = false;
    }
    if (queue.length > 0) void flush();
  }

  deps.link.on('open', ({ looks, rescue }) => {
    if (looks === null) return;
    if (looks < known) {
      // fewer changes than this page knows: the app on the hub began anew, and what it has now is what there is
      era += 1;
      known = -1;
      rescues = -1;
    }
    if (looks !== known || (rescue ?? -1) > rescues) void read();
    void flush();
  });
  // a rescue comes with what is read: also a device that missed this word sees it, as soon as it reads again
  deps.link.on('looks', ({ revision }) => {
    if (revision !== known) void read();
  });

  return {
    /** Changes of the house's looks, sent as soon as they can be. Tells once the hub has all of them, or false when any was dropped; until the hub can be reached nobody knows. */
    send(ops: readonly LookOp[]): Promise<boolean> {
      if (ops.length === 0) return Promise.resolve(true);
      const kept = new Promise<boolean>((tell) => { asking.add({ ops: new Set(ops), kept: true, tell }); });
      queue = [...queue, ...ops];
      void flush();
      return kept;
    },
    pending: (): number => queue.length,
  };
}
