import { RequestError, type Link } from '../served/link';
import { noteWrittenTemplate, WRITTEN_TEMPLATES_KEY, writtenTemplates, type SimpleStorage } from '../storage/templates-store';
import { normalizeTemplates } from './library';
import type { TemplateLibrary, TemplatesRefusal, TemplatesWhy } from './source';
import { TEMPLATE_LIMITS, type TemplateOp, type TemplatesDoc } from './types';

/** How long until templates that did not come are asked for again, while the way to the hub is there. */
export const TEMPLATES_AGAIN_MS = 5000;

/** `forget`: this device is no longer paired, so nothing of the house stays. */
export type ServedTemplates = TemplateLibrary & { forget(): void; stop(): void };
type Changed = Awaited<ReturnType<TemplateLibrary['change']>>;
/** The texts that this browser kept through the door, by template. */
type Written = ReadonlyMap<string, string>;

export interface ServedTemplatesOptions {
  /** Through the door, where a text waits for a yes at home. */
  away?: boolean;
  /** Tells what another window of this browser wrote in the storage. */
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'> | undefined;
}

/** Why the hub did not do it, by its answer; whatever is no answer of the app can have been done. */
function refusalOf(error: unknown): TemplatesRefusal {
  if (!(error instanceof RequestError)) return 'unreachable';
  const said = (error.body as { error?: unknown } | null)?.error;
  switch (error.status) {
    case 400: case 404: return 'bad';
    // no longer paired, or a page of another version: that only looks
    case 401: case 412: return 'role';
    case 403: return said === 'at-home' || said === 'full' ? said : 'role';
    case 413: return 'too-big';
    case 503: return said === 'busy' ? 'busy' : 'unreachable';
    default: return 'unreachable';
  }
}

const EMPTY: TemplatesDoc = normalizeTemplates(null);
const markOf = (id: string, text: string): string => JSON.stringify([id, text]);

/**
 * The templates of the house for a page that gets them of the app on the hub: read when the hub has another number, and
 * changed there. A change is shown when the hub did it, one after the other, and is never sent twice. Away from home this
 * device notes what it kept itself, so that works here while it waits; all windows of the browser share that.
 */
export function createServedTemplates(link: Pick<Link, 'on' | 'request' | 'later'>, storage: SimpleStorage, { away = false, target }: ServedTemplatesOptions = {}): ServedTemplates {
  let doc: TemplatesDoc = EMPTY;
  let why: TemplatesWhy = 'wait';
  /** The number of what is known; -1: nothing yet. */
  let known = -1;
  /** Goes up when the app on the hub began anew, or is no longer there for this page: what was asked before says nothing any more. */
  let era = 0;
  /** The way to an app that has templates is there. */
  let there = false;
  let reading = false;
  /** News came while they were being read: they are read once more after that. */
  let again = false;
  let rest: (() => void) | null = null;
  let turn: Promise<unknown> = Promise.resolve();
  const listeners = new Set<() => void>();

  /** What this device kept through the door and still is so, by template. */
  const notes = (): Written => (away ? writtenTemplates(storage) : new Map());
  let written: Written = notes();
  /** What went to the hub and was not seen there yet: an answer can get lost. */
  const sent = new Map<string, string>();
  /** Texts of this device and of the house that were changed here: taking that change back is no new text to this device. */
  const ours = new Set<string>();

  /**
   * Notes which texts of what the hub has are of this device. `asked`: what was noted when the hub was asked. What another
   * window of this browser noted since can be newer than the answer, so that stays; `behind`: there was such a one.
   */
  function noted({ items }: TemplatesDoc, asked: Written): { changed: boolean; behind: boolean } {
    if (!away) return { changed: false, behind: false };
    const kept = writtenTemplates(storage);
    const next = new Map<string, string>();
    for (const { id, text } of items) {
      const mine = sent.get(id) === text;
      if (mine) sent.delete(id);
      if (mine || kept.get(id) === text || written.get(id) === text) next.set(id, text);
    }
    let behind = false;
    for (const id of new Set([...kept.keys(), ...next.keys()])) {
      const [was, now] = [kept.get(id), next.get(id)];
      if (was === now) continue;
      if (was !== undefined && was !== asked.get(id)) behind = true;
      else noteWrittenTemplate(storage, id, now ?? '', now !== undefined);
    }
    const changed = next.size !== written.size || [...next].some(([id, text]) => written.get(id) !== text);
    written = next;
    return { changed, behind };
  }

  /** Another window of this browser noted something: a text that is here already and is of this device after all works at once. */
  function heard({ key }: StorageEvent): void {
    if (key !== WRITTEN_TEMPLATES_KEY) return;
    const kept = writtenTemplates(storage);
    const more = doc.items.filter(({ id, text }) => kept.get(id) === text && written.get(id) !== text);
    if (more.length === 0) return;
    written = new Map([...written, ...more.map(({ id, text }): [string, string] => [id, text])]);
    lay(doc, why, true);
  }

  function lay(next: TemplatesDoc, reason: TemplatesWhy, more = false): void {
    if (!more && why === reason && JSON.stringify(next) === JSON.stringify(doc)) return;
    [doc, why] = [next, reason];
    for (const listener of [...listeners]) listener();
  }

  /** What the hub has, unless a newer answer was here first. */
  function take(next: TemplatesDoc, asked: Written): void {
    if (next.revision < known) return;
    known = next.revision;
    const { changed, behind } = noted(next, asked);
    lay(next, null, changed);
    // which of the two is newer, the hub knows
    if (behind) void read();
  }

  /** Nothing of the house any more, for this reason. */
  function empty(reason: 'update' | 'none'): void {
    era += 1;
    known = -1;
    leave();
    lay(EMPTY, reason);
  }

  function leave(): void {
    there = false;
    rest?.();
    rest = null;
  }

  async function read(): Promise<void> {
    if (reading) {
      again = true;
      return;
    }
    reading = true;
    rest?.();
    rest = null;
    let failed: boolean;
    do {
      again = false;
      failed = false;
      const [asked, before] = [era, notes()];
      try {
        const next = normalizeTemplates(await link.request('GET', 'api/templates'));
        if (asked === era) take(next, before);
      } catch {
        failed = true;
      }
    } while (again);
    reading = false;
    if (failed && there) rest = link.later(() => { rest = null; void read(); }, TEMPLATES_AGAIN_MS);
  }

  /** Remembers what of this change is of this device once the hub has it; gives how to call that off. */
  function remember(ops: readonly TemplateOp[]): () => void {
    for (const { id, text, from } of doc.items) if (from === 'house' || written.get(id) === text) ours.add(markOf(id, text));
    for (const old of [...ours].slice(0, -4 * TEMPLATE_LIMITS.templates)) ours.delete(old);
    const before = new Map(sent);
    for (const op of ops) {
      if ('save' in op) sent.set(op.save.id, op.save.text);
      else if ('restore' in op && ours.has(markOf(op.restore.id, op.restore.text))) sent.set(op.restore.id, op.restore.text);
      else if ('restorePackage' in op) for (const { id, text } of op.restorePackage.items) { if (ours.has(markOf(id, text))) sent.set(id, text); }
      // what somebody said yes to on this device works here, and what nobody did does not, whatever was said before
      else if ('takeIn' in op) for (const { id, text } of op.takeIn.items) { if (op.takeIn.allow) sent.set(id, text); else sent.delete(id); }
    }
    return () => {
      sent.clear();
      for (const [id, text] of before) sent.set(id, text);
    };
  }

  async function send(ops: readonly TemplateOp[]): Promise<Changed> {
    if (why === 'none') return { ok: false, error: 'role' };
    if (why === 'update') return { ok: false, error: 'bad' };
    const [asked, before] = [era, notes()];
    const callOff = away ? remember(ops) : null;
    try {
      const next = normalizeTemplates(await link.request('POST', 'api/templates', { ops }));
      if (asked === era) take(next, before);
      return { ok: true };
    } catch (failure) {
      const error = refusalOf(failure);
      if (error !== 'unreachable') callOff?.();
      // it can have been done all the same, or this page did not know what is there now
      if (error === 'unreachable' || error === 'bad') void read();
      return { ok: false, error };
    }
  }

  function forget(): void {
    sent.clear();
    ours.clear();
    written = new Map();
    if (away) try { storage.removeItem(WRITTEN_TEMPLATES_KEY); } catch { /* a browser that keeps nothing */ }
    empty('none');
  }

  if (away) target?.addEventListener('storage', heard);
  const stops = [
    () => target?.removeEventListener('storage', heard),
    link.on('open', ({ templates }) => {
      if (templates === undefined) { empty('update'); return; }
      there = true;
      if (templates < known) {
        // fewer changes than this page knows: the app on the hub began anew, and what it has now is what there is
        era += 1;
        known = -1;
      }
      if (why !== null) lay(doc, 'wait');
      if (templates !== known) void read();
    }),
    link.on('templates', ({ revision }) => { if (revision !== known) void read(); }),
    link.on('lost', leave),
    link.on('unpaired', forget),
  ];
  return {
    list: () => doc,
    why: () => why,
    where: () => (away ? 'away' : 'house'),
    writtenHere: (id, text) => written.get(id) === text,
    change(ops) {
      const done = turn.then(() => send(ops));
      turn = done;
      return done;
    },
    subscribe(run) {
      listeners.add(run);
      return () => { listeners.delete(run); };
    },
    forget,
    stop() {
      for (const stop of stops) stop();
      era += 1;
      leave();
    },
  };
}
