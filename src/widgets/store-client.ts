import type { PageDisk } from '../storage/page-disk';
import {
  jsonOf, STORE_MAX, StoreNo, storeBytes,
  type GivenEntry, type Json, type ShownEntry, type StoreAnswer, type StoreAsk, type StoreChange, type StoreClient, type StoreError, type StoreInfo, type StoreManage,
  type StoreNoWhy, type StoreOp, type StoreReason, type StoreSight, type StoreStand, type StoreTransport, type WidgetStore,
} from './stores';

// What widgets keep, as a page sees it: what the hub has, with what was changed here on top of it. A change stands there at
// once and goes to the hub in the background; without a connection it waits, also when the page is closed, and arrives later.

export interface StoreClientDeps {
  way: StoreTransport;
  disk: PageDisk;
  /** The hub the stores are of: for another one there is another client. */
  hub: string;
  now(): number;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
  /** Whether somebody can see the page. */
  visible(): boolean;
  onVisible(listener: () => void): () => void;
}

/** Without an answer for this long a change is shown as one that waits. */
const LATE_MS = 2000;
/** How long a connection may be away before that is said: a stream often comes back at once. */
const AWAY_MS = 5000;
/** How often something is tried again: later every time, up to the most. */
const FIRST_MS = 1000;
const MOST_MS = 30_000;
const DISK_MS = 30_000;
/** How often something that has no room on the hub, and is nowhere else any more, goes again. */
const ROOM_MS = 5 * 60_000;
/** A store that is on no dashboard for the hub: the dashboards can still be on their way. After this long it is said. */
const NONE_MS = 60_000;
/** How often to look whether the hub has stores, as long as that is not known. */
const CAN_MS = 1000;
/** How soon the list of all stores is asked for again when no answer came. */
const LIST_MS = 5000;
const MINUTE = 60_000;

/** What a key becomes; null: it goes. */
type To = { value: Json } | null;
type Said = 'ok' | 'waiting' | StoreReason;
/** A change that the hub does not have yet, or not for certain. */
interface Wait {
  to: To;
  /** The revision of the key that the first change of it saw; 0: it was not there. */
  saw: number;
  /** Only when nobody changed it since, also at the first attempt. */
  strict: boolean;
  /** It did not arrive at once. */
  late: boolean;
  /** Put back by this device: what stands there by then stays, and nobody has to hear that. */
  quiet: boolean;
  /** Its contents were gone from the hub, so this can be the last copy: without room there it goes on waiting here. */
  only: boolean;
  /** There was no room for it: it goes again after a while, and nothing else waits for that. */
  held: boolean;
  /** Made by an own widget before this version of it ran here: it goes, and is shown only once the hub says that this one reads there. */
  past?: true;
  /** Somebody waits until the hub has it on its disk. */
  soon?: true;
  /** What was sent of this key without an answer: the hub can have it. */
  tried: To[];
  /** On the clock of who keeps it. */
  made: number;
  order: number;
  /** Who wants to know what became of it. */
  asked: ((said: Said) => void)[];
}

interface State {
  id: string;
  widget: string;
  /** What the hub has, as far as this page knows. */
  base: Map<string, GivenEntry>;
  /** Whether the hub ever said what it has, now or to an earlier page. */
  known: boolean;
  mark: string | undefined;
  may: boolean;
  ahead: number;
  readAt: number | null;
  /** The time of the last reading that is on the disk. */
  keptAt: number;
  error: StoreError | null;
  noneSince: number | null;
  disk: boolean;
  /** What waits, and what is on its way now; in the order it was made. */
  waits: Map<string, Wait>;
  flight: Map<string, Wait>;
  sending: boolean;
  /** The answer takes long. */
  slow: boolean;
  /** The hub said last that its contents are gone: then this device can be the only one that has them, also after the page was opened again. */
  lost: boolean;
  /** This page heard that its contents were gone, and then what somebody else began with. */
  begun: boolean;
  /** What an earlier page left is still being read; and what the hub had and does not have any more since that began. */
  loading: Promise<void> | null;
  went: Set<string>;
  /** Begins again on the hub, where its contents are gone; what stood here before that, for when the hub does not do it. */
  anew: Pick<State, 'base' | 'mark' | 'waits'> | null;
  /** Something was sent without an answer: it is read before anything else goes. */
  unsure: boolean;
  /** The hub can have something newer. */
  stale: boolean;
  /** What stands here is of before the page was opened, shown or connected: others can have changed it long ago, so a change goes only where nobody did. */
  old: boolean;
  /** Goes up with every change that is sent: what was read before that says less than the answer to it. */
  turn: number;
  most: number;
  tries: number;
  timer: unknown;
  roomTimer: unknown;
  listeners: Set<(sight: StoreSight, change: StoreChange | null) => void>;
  lookers: number;
  sight: StoreSight | null;
  /** What was told last besides the contents. */
  facts: string;
  /** The names under which this page knows what waits on the disk, and whether the contents wait to be kept. */
  records: Map<string, string>;
  keeping: boolean;
  face: WidgetStore;
}

/** The file of an own widget can become another: what was read for one version is not for the next, and nobody knows for which one a disk kept it. */
const isOwn = (widget: string): boolean => widget.startsWith('own:');
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const bytesOf = (text: string): number => new TextEncoder().encode(text).length;
const same = (to: To, entry: { value: Json } | undefined): boolean => (to === null || entry === undefined ? to === null && entry === undefined : JSON.stringify(to.value) === JSON.stringify(entry.value));
const longer = (tries: number, most: number): number => Math.min(FIRST_MS * 2 ** Math.min(tries, 10), most);

const seenKey = (hub: string, id: string): string => `seen:${hub}:${id}`;
const waitsOf = (hub: string): string => `wait:${hub}:`;
const waitKey = (hub: string, id: string, key: string): string => `${waitsOf(hub)}${id}:${key}`;
/** Where it stands that this browser was asked, once since it was paired, what it takes along of what it kept by itself. */
export const askedKey = (hub: string): string => `asked:${hub}`;
/** Every kind of what a browser has of a hub; what it keeps for itself (`kept:`) is not among them. */
const OF_A_HUB = ['seen:', 'wait:', 'asked:'] as const;

/** Takes away what this browser has of stores on a hub, except of the one it is paired with now (null: of every one). */
export async function forgetStores(disk: PageDisk, keep: string | null): Promise<void> {
  for (const kind of OF_A_HUB) {
    if (keep === null) {
      await disk.remove(kind);
      continue;
    }
    const others = (await disk.all(kind)).map(([key]) => key).filter((key) => key.split(':')[1] !== keep);
    if (others.length > 0) await disk.changeAll(new Map(others.map((key) => [key, () => undefined])));
  }
}

const isTo = (value: unknown): value is To => value === null || (isRecord(value) && jsonOf(value['value']) !== undefined);
/** A change of an earlier page, or null when it makes no sense to this one. */
function readWait(raw: unknown, widget: string): { wait: Wait; record: string } | null {
  if (!isRecord(raw) || raw['version'] !== 1 || raw['widget'] !== widget) return null;
  const { to, saw, strict, quiet, only, tried, made, order, record } = raw;
  if (!isTo(to) || !isNumber(saw) || !Array.isArray(tried) || !tried.every(isTo) || !isNumber(made) || !isNumber(order) || typeof record !== 'string') return null;
  return { wait: { to, saw, strict: strict === true, late: true, quiet: quiet === true, only: only === true, held: false, tried, made, order, asked: [], ...(isOwn(widget) ? { past: true } : {}) }, record };
}
function readSeen(raw: unknown, widget: string): Pick<State, 'base' | 'mark' | 'may' | 'ahead' | 'readAt' | 'lost'> | null {
  if (!isRecord(raw) || raw['version'] !== 1 || raw['widget'] !== widget) return null;
  const { mark, may, ahead, at, entries, lost } = raw;
  const isEntry = (one: unknown): one is [string, GivenEntry] =>
    Array.isArray(one) && typeof one[0] === 'string' && isRecord(one[1]) && one[1]['value'] !== undefined && [one[1]['rev'], one[1]['made'], one[1]['at']].every(isNumber);
  if (typeof mark !== 'string' || typeof may !== 'boolean' || !isNumber(ahead) || !isNumber(at) || !Array.isArray(entries) || !entries.every(isEntry)) return null;
  return { base: new Map(entries), mark, may, ahead, readAt: at, lost: lost === true };
}

export function createStoreClient({ way, disk, hub, now, visible, onVisible, ...timers }: StoreClientDeps): StoreClient & {
  /** Another version of an own widget runs from now on: it gets nothing of what was read for the one before, only what is said from then on. */
  renew(widget: string): void;
} {
  const states = new Map<string, State>();
  /** A browser that keeps its own stores has them already. */
  const keeps = way.where === 'home' || way.where === 'away';
  const page = [...crypto.getRandomValues(new Uint8Array(8))].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  let over = false;
  /** The hub does not know this device any more: nothing is asked until there is a connection again. */
  let unpaired = false;
  /** The connection is away, or did not come yet, only for a moment. */
  let patient = true;
  let persisted = false;
  let last = 0;
  /** Goes up all the time, also from one page to the next. */
  const next = (): number => { last = Math.max(last + 1, now()); return last; };

  const pending = new Set<unknown>();
  function after(ms: number, act: () => void): unknown {
    const handle = timers.setTimeout(() => { pending.delete(handle); act(); }, ms);
    pending.add(handle);
    return handle;
  }
  function cancel(handle: unknown): null {
    if (pending.delete(handle)) timers.clearTimeout(handle);
    return null;
  }

  // the disk: one thing after the other

  let tail: Promise<void> = Promise.resolve();
  function keep(job: () => Promise<unknown>): void {
    if (keeps) tail = tail.then(job).then(() => {}, () => {});
  }
  /** A disk that does not answer holds nothing back. */
  function orLate(job: Promise<void>): Promise<void> {
    let slow: unknown = null;
    return Promise.race([job.catch(() => {}), new Promise<void>((done) => { slow = after(LATE_MS, done); })]).then(() => { cancel(slow); });
  }
  function keepSeen(state: State): void {
    if (!keeps || state.keeping || isOwn(state.widget)) return;
    if (state.loading) {
      // what an earlier page left there is read before anything goes over it
      void state.loading.then(() => { if (!over) keepSeen(state); });
      return;
    }
    state.keeping = true;
    keep(async () => {
      state.keeping = false;
      const { widget, mark, may, ahead, readAt, base, lost } = state;
      state.keptAt = readAt ?? 0;
      await disk.change(seenKey(hub, state.id), () => (state.error === 'gone' ? undefined : { version: 1, widget, mark, may, ahead, at: readAt, entries: [...base], ...(lost ? { lost } : {}) }));
    });
  }
  /** What waits of these keys, as an earlier page would want to have left it: with what is on its way now. */
  function keepWaits(state: State, keys: Iterable<string>): void {
    if (!keeps) return;
    const changes = new Map<string, (there: unknown) => unknown>();
    for (const key of new Set(keys)) {
      const [sent, wait] = [state.flight.get(key), state.waits.get(key)];
      const { to, strict, quiet, only, made, order } = wait ?? sent ?? {};
      const known = state.records.get(key);
      if (to === undefined) {
        state.records.delete(key);
        // another tab can have something of its own waiting there
        changes.set(waitKey(hub, state.id, key), (there) => (isRecord(there) && there['record'] === known ? undefined : there));
        continue;
      }
      const record = `${page}-${next()}`;
      state.records.set(key, record);
      const kept = { version: 1, widget: state.widget, to, saw: (sent ?? wait)!.saw, strict, quiet, only, tried: [...(sent ? [...sent.tried, sent.to] : []), ...(wait?.tried ?? [])], made, order, record };
      // what another tab changed after this goes instead of it
      changes.set(waitKey(hub, state.id, key), (there) => (isRecord(there) && there['record'] !== known && (readWait(there, state.widget)?.wait.order ?? 0) > kept.order! ? there : kept));
    }
    if (changes.size > 0) keep(() => disk.changeAll(changes));
  }

  /** The keys of which something else waits now than did then, or nothing. */
  const otherIn = ({ waits }: State, then: ReadonlyMap<string, Wait>): string[] => [...then].flatMap(([key, each]) => (waits.get(key) === each ? [] : [key]));
  /** What is on its way now was kept when it went. */
  const notSent = ({ flight, waits }: State, keys: Iterable<string>): string[] => [...keys].filter((key) => waits.has(key) || !flight.has(key));

  // what is shown

  function shownOf({ base, known, flight, waits }: State): Map<string, ShownEntry> {
    const shown = new Map([...(known ? base : [])].map(([key, entry]): [string, ShownEntry] => [key, { ...entry, waiting: false }]));
    for (const each of [flight, waits]) {
      for (const [key, { to, late, made, past }] of each) {
        if (past && !known) continue;
        const kept = base.get(key);
        if (to === null) shown.delete(key);
        else shown.set(key, { value: to.value, rev: kept?.rev ?? 0, made: kept?.made ?? made, at: made, ...(!kept || kept.own ? { own: true } : {}), waiting: late });
      }
    }
    return shown;
  }
  const lateIn = ({ flight, waits }: State): number => [...new Map([...flight, ...waits]).values()].filter(({ late }) => late).length;

  function standOf({ error, noneSince, known }: State): StoreStand {
    if (way.can() === false) return 'update';
    if (error !== null && (error !== 'none' || now() - noneSince! >= NONE_MS)) return error;
    if (!way.up() && !patient) return 'offline';
    return known ? 'ready' : 'reading';
  }
  function sightOf(state: State): StoreSight {
    if (state.sight) return state.sight;
    const entries = shownOf(state);
    const waiting = lateIn(state);
    state.sight = {
      stand: standOf(state), where: way.where, entries, may: state.known ? state.may : way.where !== 'away', bytes: storeBytes({ version: 1, rev: 0, entries: Object.fromEntries(entries) }), waiting,
      disk: state.disk && waiting > 0, readAt: state.readAt, ahead: state.ahead, ...(state.mark === undefined ? {} : { mark: state.mark }),
    };
    return state.sight;
  }
  /** What is seen besides the contents. The time it was read is shown in minutes. */
  function factsOf(state: State): string {
    const { stand, may, waiting, disk: full, readAt } = sightOf(state);
    return JSON.stringify([stand, may, waiting, full, readAt === null ? null : Math.floor(readAt / MINUTE)]);
  }
  function tell(state: State, change: StoreChange | null): void {
    state.sight = null;
    state.facts = factsOf(state);
    for (const listener of [...state.listeners]) listener(sightOf(state), change);
  }

  /** Something is known now that was not: tells what that changed. What is other than it was shown comes from elsewhere. */
  function learn(state: State, act: (no: (key: string, reason: StoreReason) => void) => boolean): void {
    const [was, wasKnown] = [sightOf(state).entries, state.known];
    const refused = new Map<StoreReason, string[]>();
    const moved = act((key, reason) => { refused.set(reason, [...refused.get(reason) ?? [], key]); });
    state.sight = null;
    let told = false;
    const say = (change: StoreChange | null): void => { told = true; tell(state, change); };
    if (moved && wasKnown) {
      const [is, said] = [sightOf(state).entries, new Set([...refused.values()].flat())];
      const keys = [...new Set([...was.keys(), ...is.keys()])].filter((key) => !said.has(key) && !same(was.get(key) ?? null, is.get(key)));
      if (keys.length > 0) say({ keys, by: 'elsewhere' });
    }
    for (const [reason, keys] of refused) say({ keys, by: reason === 'conflict' ? 'elsewhere' : 'here', reason });
    if (!told && (moved || factsOf(state) !== state.facts)) say(null);
  }
  /** What everybody can see of the connection changed. */
  const look = (): void => { for (const state of [...states.values()]) learn(state, () => false); };

  // what waits

  function settle(wait: Wait, said: Said): void {
    for (const asked of wait.asked.splice(0)) asked(said);
  }
  /** None of it can go now. */
  function park(state: State): void {
    for (const each of state.waits.values()) {
      each.late = true;
      settle(each, 'waiting');
    }
  }
  /** What was on its way waits again, before what came after it. */
  function back(state: State, sent: readonly [string, Wait][], lost = false): void {
    const queued = state.waits;
    state.waits = new Map();
    for (const [key, each] of sent) {
      const tried = lost ? [...each.tried, each.to] : each.tried;
      const later = queued.get(key);
      if (later) Object.assign(later, { saw: each.saw, tried: [...tried, ...later.tried], asked: [...each.asked.splice(0), ...later.asked] });
      else state.waits.set(key, Object.assign(each, { tried }));
    }
    for (const [key, each] of queued) state.waits.set(key, each);
  }
  function refuseAll(state: State, sent: readonly [string, Wait][], reason: StoreReason, no: (key: string, reason: StoreReason) => void): void {
    for (const [key, each] of new Map([...sent, ...state.waits])) no(key, reason);
    for (const [, each] of [...sent, ...state.waits]) settle(each, reason);
    state.waits = new Map();
  }
  /** The hub just said what it has: that tells what became of an attempt without an answer, and what of all that waits still has to go. */
  function tidy(state: State): void {
    for (const [key, each] of [...state.waits]) {
      const entry = state.base.get(key);
      if (each.tried.some((to) => same(to, entry))) Object.assign(each, { saw: entry?.rev ?? 0, tried: [] });
      if (same(each.to, entry)) {
        settle(each, 'ok');
        state.waits.delete(key);
      }
    }
  }

  // what the hub says

  type Whole = Extract<StoreAnswer, { mark: string }>;
  /** Whether it says anything new. `turn`: when it was asked; `sent`: what this is the answer to. */
  function absorb(state: State, { mark, whole, entries, gone, may, now: there }: Whole, turn = state.turn, sent: ReadonlyMap<string, Wait> = new Map()): boolean {
    const moved = !state.known || (whole && state.base.size > 0) || gone.length > 0 || Object.keys(entries).length > 0;
    const had = state.lost && may ? state.base : null;
    const was = state.loading ? [...state.base.keys()] : [];
    if (whole) state.base = new Map();
    for (const key of gone) state.base.delete(key);
    for (const [key, entry] of Object.entries(entries)) state.base.set(key, entry);
    for (const key of was) if (!state.base.has(key)) state.went.add(key);
    // nothing has to wait any more for a store that is there
    if (state.error !== null) Object.assign(state, { tries: 0, timer: cancel(state.timer) });
    if (turn !== state.turn) {
      // asked for the version before this one: that says what became of a change, and not what is there for this one
      Object.assign(state, { mark: undefined, may, ahead: there - now(), stale: true, error: null, noneSince: null, lost: false });
      return moved;
    }
    // what is on the disk can still be from before its contents were gone
    const heard = state.error !== null;
    const kept = state.known && !moved && !state.lost && !heard && state.may === may && now() - state.keptAt < MINUTE;
    Object.assign(state, { mark, may, ahead: there - now(), readAt: now(), known: true, error: null, noneSince: null, begun: state.begun || (heard && state.lost), lost: false, old: false });
    if (had) addTo(state, had, sent, heard);
    if (!kept) keepSeen(state);
    return moved;
  }

  /**
   * Somebody else began it again: what only this device had of it goes there too, and what is there by then stays. What was
   * changed here on a page that had not `heard` that it was gone still goes where nobody made anything else of what it saw.
   */
  function addTo(state: State, had: ReadonlyMap<string, GivenEntry>, sent: ReadonlyMap<string, Wait>, heard: boolean): void {
    for (const [key, { value, made }] of had) {
      const [entry, going, wait] = [state.base.get(key), sent.get(key), state.waits.get(key)];
      if (entry && (heard || !same({ value }, entry))) continue;
      for (const each of [going, wait]) {
        // another device that had the same can still put it there first
        if (each) Object.assign(each, { saw: entry?.rev ?? 0, strict: true, only: each.only || (!entry && each.to !== null), tried: [...each.tried, { value }] });
      }
      if (entry || going || wait) continue;
      state.waits.set(key, { to: { value }, saw: 0, strict: true, late: false, quiet: true, only: true, held: false, tried: [], made, order: next(), asked: [] });
    }
    keepWaits(state, [...had.keys()].filter((key) => state.waits.has(key)));
  }

  /** There is no such store now, or nothing in it that can be read. */
  function none(state: State, sent: readonly [string, Wait][], error: StoreError, no: (key: string, reason: StoreReason) => void): boolean {
    state.error = error;
    if (error === 'missing' && !state.lost) {
      state.lost = true;
      if (state.known) keepSeen(state);
    }
    state.noneSince = error === 'none' ? state.noneSince ?? now() : null;
    if (error === 'gone') {
      refuseAll(state, sent, 'gone', no);
      Object.assign(state, { base: new Map(), mark: undefined, anew: null, lost: false });
      keepSeen(state);
      return true;
    }
    back(state, sent);
    park(state);
    if (error === 'none') {
      if (state.listeners.size > 0 || now() - state.noneSince! < NONE_MS) again(state, longer(state.tries++, NONE_MS));
      else undo(state);
    }
    return false;
  }

  /** It is not begun again now: what stood here before that does so once more, with what was changed since. */
  function undo(state: State): void {
    if (!state.anew) return;
    const { base, mark, waits } = state.anew;
    const since = [...state.waits].filter(([, { quiet }]) => !quiet);
    Object.assign(state, { base, mark, waits: new Map([...waits, ...since]), anew: null });
  }

  function again(state: State, ms: number): void {
    cancel(state.timer);
    state.timer = after(ms, () => {
      state.timer = null;
      if (state.unsure || (state.error !== null && !state.anew)) {
        state.stale = true;
        readSoon();
      } else pump(state);
    });
  }

  // changes, to the hub: of one store one request at a time

  const reachable = (): boolean => !over && !unpaired && way.up() && way.can() === true;
  const maySend = (state: State): boolean => reachable() && state.timer === null && !state.unsure && (state.error === null || state.anew !== null);

  /** Sends what waits, when it can go now; what became of the request, or null when none went. */
  function pump(state: State): Promise<Said> | null {
    const some = (): boolean => state.anew !== null || [...state.waits.values()].some(({ held }) => !held);
    if (state.sending || !maySend(state) || !some()) return null;
    if (!keeps || state.anew || ![...state.waits.values()].some(({ late }) => late)) return send(state);
    state.sending = true;
    return orLate(overtake(state)).then(() => {
      state.sending = false;
      if (!over && maySend(state) && some()) return send(state);
      if (state.stale) readSoon();
      return 'waiting';
    });
  }

  /** What waited can have been changed again since in another tab of this browser: then that goes, whichever of them sends it. */
  async function overtake(state: State): Promise<void> {
    await tail;
    const prefix = waitKey(hub, state.id, '');
    const kept = new Map((await disk.all(prefix)).map(([name, raw]) => [name.slice(prefix.length), readWait(raw, state.widget)]));
    if (over) return;
    const keys: string[] = [];
    for (const [key, each] of state.waits) {
      const found = kept.get(key);
      if (!each.late || !state.records.has(key)) continue;
      // the other tab sent its change already: that this one comes too late is nobody else's doing
      if (!found) each.quiet = true;
      else if (found.record !== state.records.get(key) && found.wait.order > each.order) {
        const { to, saw, strict, made, order } = found.wait;
        if (JSON.stringify(to) !== JSON.stringify(each.to)) keys.push(key);
        Object.assign(each, { to, saw, strict, made, order, tried: [...each.tried, ...found.wait.tried] });
        state.records.set(key, found.record);
      }
    }
    if (keys.length > 0) tell(state, { keys, by: 'here' });
  }

  async function send(state: State): Promise<Said> {
    const ops: StoreOp[] = [];
    const sent: [string, Wait][] = [];
    let size = 2;
    for (const [key, each] of state.waits) {
      if (each.held) continue;
      const saw = each.late || each.strict ? { if: each.saw } : {};
      const op: StoreOp = each.to === null ? { remove: key, ...saw } : { set: key, value: each.to.value, ...saw };
      const more = bytesOf(JSON.stringify(op)) + 1;
      if (ops.length > 0 && (size + more > Math.min(way.most, state.most) || ops.length >= STORE_MAX.ops)) break;
      size += more;
      ops.push(op);
      sent.push([key, each]);
    }
    for (const [key] of sent) state.waits.delete(key);
    Object.assign(state, { flight: new Map(sent), sending: true, stale: false, turn: state.turn + 1 });
    const { turn } = state;
    // a page that is closed before the answer comes has to know later what was sent
    keepWaits(state, state.flight.keys());
    const late = after(LATE_MS, () => learn(state, () => {
      state.slow = true;
      for (const [, each] of [...sent, ...state.waits]) {
        each.late = true;
        settle(each, 'waiting');
      }
      return true;
    }));
    const ask: StoreAsk = { ...askOf(state), ...(state.anew ? { anew: true } : {}), ...(sent.some(([, { soon }]) => soon) ? { soon: true } : {}) };
    const answer = await way.write(ask, ops).catch((error: unknown): StoreNoWhy => (error instanceof StoreNo ? error.why : 'lost'));
    cancel(late);
    if (over) return 'waiting';
    let said: Said = 'waiting';
    const before = new Map(state.waits);
    learn(state, (no) => {
      Object.assign(state, { flight: new Map(), sending: false, slow: false });
      if (typeof answer === 'string') said = failed(state, sent, answer, size, no);
      else if ('error' in answer) {
        none(state, sent, answer.error, no);
        if (answer.error === 'gone') said = 'gone';
        else if (ask.anew && answer.error !== 'none') {
          // the hub begins one without contents for whoever may write there, and never one that it cannot read
          said = answer.error === 'missing' ? 'not-allowed' : 'gone';
          if (said === 'not-allowed') state.may = false;
          undo(state);
        }
      } else said = written(state, sent, answer, turn, no);
      return true;
    });
    keepWaits(state, [...sent.map(([key]) => key), ...otherIn(state, before)]);
    pump(state);
    if (state.stale) readSoon();
    return said;
  }

  function failed(state: State, sent: readonly [string, Wait][], why: StoreNoWhy, size: number, no: (key: string, reason: StoreReason) => void): Said {
    // what was read meanwhile was put aside for the answer to this
    state.stale = true;
    if (why === 'not-allowed') {
      state.may = false;
      if (state.anew) {
        back(state, sent);
        park(state);
        undo(state);
      } else refuseAll(state, sent, why, no);
      return why;
    }
    if (why === 'too-big') {
      if (sent.length > 1) {
        // it takes less than was thought: in smaller parts
        state.most = Math.floor(size / 2);
        back(state, sent);
        return 'waiting';
      }
      for (const [key, each] of sent) {
        no(key, why);
        settle(each, why);
      }
      return why;
    }
    back(state, sent, why === 'lost');
    park(state);
    if (why === 'unpaired') unpaired = true;
    else {
      state.unsure ||= why === 'lost';
      again(state, longer(state.tries++, MOST_MS));
    }
    return 'waiting';
  }

  function written(state: State, sent: readonly [string, Wait][], answer: Whole, turn: number, no: (key: string, reason: StoreReason) => void): Said {
    const { results } = answer;
    const { lost } = state;
    absorb(state, answer, turn, new Map(sent));
    state.anew = null;
    if (!results) {
      // it read, and changed nothing: this device may not
      state.may = false;
      refuseAll(state, sent, 'not-allowed', no);
      return 'not-allowed';
    }
    state.tries = 0;
    const left: [string, Wait][] = [];
    let full = false;
    sent.forEach(([key, each], at) => {
      const [result, entry, later] = [results[at] ?? 'disk', state.base.get(key), state.waits.get(key)];
      if (result === 'disk') {
        full = true;
        left.push([key, each]);
        return;
      }
      if (result === 'conflict' && (each.tried.some((to) => same(to, entry)) || (lost && each.saw === (entry?.rev ?? 0)))) {
        // it is what this device sent itself, and what never got an answer; or it was begun again, and nobody made anything else of what this device had
        left.push([key, Object.assign(each, { saw: entry?.rev ?? 0, tried: lost ? each.tried : [] })]);
        return;
      }
      if (each.only && (result === 'full' || result === 'house-full')) {
        settle(each, each.quiet ? result : 'waiting');
        left.push([key, Object.assign(each, { late: true, held: true })]);
        return;
      }
      settle(each, result);
      if (result === 'conflict') {
        if (later) settle(later, result);
        state.waits.delete(key);
        if (!each.quiet) no(key, result);
        return;
      }
      if (result !== 'ok') no(key, result);
      // what came after it saw what this one made of it
      if (later) later.saw = entry?.rev ?? 0;
    });
    back(state, left);
    const held = [...state.waits.values()].some((each) => each.held);
    state.disk = full || held;
    if (held) {
      state.roomTimer ??= after(ROOM_MS, () => {
        state.roomTimer = null;
        for (const each of state.waits.values()) each.held = false;
        pump(state);
      });
    }
    if (full) {
      park(state);
      again(state, DISK_MS);
    }
    if (state.known) tidy(state);
    return full ? 'waiting' : 'ok';
  }

  // reading: everything that is open in one question

  const askOf = ({ id, widget, mark }: State): StoreAsk => ({ id, widget, ...(mark === undefined ? {} : { mark }) });
  let reading = false;
  let queued = false;
  let readTimer: unknown = null;
  let readTries = 0;

  function readSoon(): void {
    if (queued || over) return;
    queued = true;
    queueMicrotask(() => { queued = false; void readNow(); });
  }
  function readAfter(ms: number): void {
    readTimer = after(ms, () => { readTimer = null; void readNow(); });
  }

  async function readNow(): Promise<void> {
    if (over || unpaired || reading || readTimer !== null || !way.up()) return;
    if (way.can() === null) { readAfter(CAN_MS); return; }
    const asked: State[] = [];
    if (way.can()) {
      for (const state of states.values()) {
        const wanted = state.listeners.size > 0 || state.lookers > 0 || state.waits.size > 0 || state.readAt === null;
        // an answer says only which store it is of: the same one for another widget waits for the next question
        if (state.stale && !state.sending && wanted && !asked.some(({ id }) => id === state.id)) asked.push(state);
      }
    }
    if (asked.length === 0) {
      if (way.can() === false) look();
      lookOn();
      return;
    }
    reading = true;
    const turns = asked.map((state) => { state.stale = false; return state.turn; });
    const answers = await way.read(asked.map(askOf)).catch((error: unknown) => {
      if (error instanceof StoreNo && error.why === 'unpaired') unpaired = true;
      return null;
    });
    reading = false;
    if (over) return;
    let failed = false;
    asked.forEach((state, at) => {
      const answer = answers?.find(({ id }) => id === state.id);
      if (!answer) failed = state.stale = true;
      // something was changed since: the answer to that says more
      else if (state.turn === turns[at]) took(state, answer);
    });
    if (failed && !unpaired) readAfter(longer(readTries++, MOST_MS));
    else readTries = 0;
    if ([...states.values()].some(({ stale }) => stale)) readSoon();
    lookOn();
  }

  function took(state: State, answer: StoreAnswer): void {
    const before = new Map(state.waits);
    learn(state, (no) => {
      state.unsure = false;
      if ('error' in answer) return none(state, [], answer.error, no);
      const moved = absorb(state, answer);
      // somebody else began it again, or this device did and never heard so
      state.anew = null;
      tidy(state);
      if (!answer.may) refuseAll(state, [], 'not-allowed', no);
      return moved || state.waits.size !== before.size;
    });
    keepWaits(state, [...otherIn(state, before), ...[...before.keys()].filter((key) => state.waits.get(key)?.tried.length === 0)]);
    pump(state);
  }

  let lookTimer: unknown = null;
  /** While somebody looks and nothing comes by itself. */
  function lookOn(): void {
    if (over || lookTimer !== null || way.lookMs === 0 || !visible() || !way.up() || ![...states.values()].some(({ lookers }) => lookers > 0)) return;
    lookTimer = after(way.lookMs, () => {
      lookTimer = null;
      if (!visible() || !way.up()) return;
      for (const state of states.values()) if (state.lookers > 0) state.stale = true;
      readSoon();
    });
  }

  // what a page asks

  function change(state: State, ops: readonly StoreOp[], { soon }: { soon?: true } = {}): Promise<Said[]> {
    const all = (said: Said): Promise<Said[]> => Promise.resolve(ops.map(() => said));
    if (over || (state.known && !state.may && state.error === null)) return all('not-allowed');
    if (state.error !== null && state.error !== 'none') return all('gone');
    const changes = ops.map((op): { key: string; to: To; seen?: number } | null => {
      const key = 'set' in op ? op.set : op.remove;
      const value = 'set' in op ? jsonOf(op.value) : null;
      if (value === undefined || jsonOf({ [key]: null }) === undefined || [...key].length > STORE_MAX.key || bytesOf(JSON.stringify(value)) > STORE_MAX.value) return null;
      return { key, to: 'set' in op ? { value } : null, ...(op.if === undefined ? {} : { seen: op.if }) };
    });
    const keys = new Set(changes.flatMap((each) => (each ? [each.key] : [])));
    if (new Set([...state.flight.keys(), ...state.waits.keys(), ...keys]).size > STORE_MAX.waiting) return all('full');
    if (!persisted && keys.size > 0) {
      persisted = true;
      void disk.persist().catch(() => false);
    }
    const [shown, late, made, behind] = [sightOf(state).entries, state.slow || !maySend(state), now() + state.ahead, state.known && state.old];
    const results = changes.map((each): Promise<Said> => {
      if (!each) return Promise.resolve('too-big');
      const { key, to, seen } = each;
      const [entry, sent, earlier] = [state.base.get(key), state.flight.get(key), state.waits.get(key)];
      // all of one call saw what stood there before it
      const stood = shown.get(key);
      if (seen !== undefined && state.known && !same(to, stood) && seen !== (stood?.rev ?? 0)) return Promise.resolve('conflict');
      state.waits.delete(key);
      // of one that has yet to begin again nobody knows what the hub has
      if (state.known && !state.anew && !sent && !earlier?.tried.length && same(to, entry)) {
        // it is again what the hub has
        if (earlier) settle(earlier, 'ok');
        return Promise.resolve('ok');
      }
      return new Promise((asked) => {
        state.waits.set(key, {
          to, saw: earlier?.saw ?? (state.known ? entry?.rev ?? 0 : seen ?? 0), strict: behind || seen !== undefined, late: late || earlier?.late === true, quiet: false,
          only: (earlier ?? sent)?.only === true, held: false,
          tried: earlier?.tried ?? [], made, order: next(), asked: [...earlier?.asked ?? [], asked], ...(soon || earlier?.soon ? { soon: true } : {}),
        });
      });
    });
    if (late) park(state);
    const changed = [...keys].filter((key) => !same(shown.get(key) ?? null, shownOf(state).get(key)));
    tell(state, changed.length > 0 ? { keys: changed, by: 'here' } : null);
    void pump(state);
    keepWaits(state, notSent(state, keys));
    return Promise.all(results);
  }

  async function revive(state: State): Promise<Said> {
    // what an earlier page left goes along
    if (state.loading) await orLate(state.loading);
    if (over || (state.known && !state.may)) return 'not-allowed';
    // somebody else did it already
    if (state.error !== 'missing') return 'ok';
    if (state.anew) return await pump(state) ?? 'waiting';
    const rows = [...shownOf(state)].map(([key, { value, made }]) => ({ key, to: { value }, made }));
    const before = { base: state.base, mark: state.mark, waits: new Map(state.waits) };
    // what was taken away here goes along: until the hub answers, only that says that it is not to come back
    const went = [...state.waits].flatMap(([key, { to, made }]) => (to === null ? [{ key, to, made }] : []));
    const keys = [...rows, ...went].map(({ key }) => key);
    for (const each of state.waits.values()) settle(each, 'waiting');
    const results = [...rows, ...went].map(({ key, to, made }) => new Promise<Said>((asked) => {
      state.waits.delete(key);
      state.waits.set(key, { to, saw: 0, strict: true, late: false, quiet: true, only: to !== null, held: false, tried: [], made, order: next(), asked: [asked] });
    }));
    Object.assign(state, { base: new Map(), mark: undefined, anew: before });
    state.sight = null;
    if (!maySend(state)) park(state);
    const going = pump(state);
    keepWaits(state, notSent(state, keys));
    const said: Said[] = await Promise.all([going ?? 'waiting' as const, ...results]);
    return said.find((one) => one !== 'ok' && one !== 'conflict' && one !== 'waiting') ?? (said.includes('waiting') ? 'waiting' : 'ok');
  }

  /** What an earlier page left: what was seen last, and what waited. */
  async function load(state: State): Promise<void> {
    const prefix = waitKey(hub, state.id, '');
    const [seen, waits] = await Promise.all([disk.get(seenKey(hub, state.id)), disk.all(prefix)]);
    state.loading = null;
    if (over || state.error === 'gone') return;
    const found = waits.flatMap(([name, raw]) => { const one = readWait(raw, state.widget); return one ? [{ key: name.slice(prefix.length), ...one }] : []; }).sort((a, b) => a.wait.order - b.wait.order);
    const before = readSeen(seen, state.widget);
    // the hub can have said already that it was gone, or what somebody else began with since
    const lost = state.lost || state.begun || before?.lost === true;
    const had = before && lost && state.known && state.error === null && state.may ? new Map([...before.base].filter(([key]) => !state.went.has(key))) : null;
    if (found.length === 0 && !had && (state.known || !before)) return;
    if (!state.known && before) {
      Object.assign(state, { ...before, known: true, old: true, lost });
      if (lost && !before.lost) keepSeen(state);
    }
    const fresh = state.waits;
    state.waits = new Map();
    for (const { key, wait: old, record } of found) {
      const [later, sent] = [fresh.get(key), state.flight.get(key)];
      if (later) Object.assign(later, { saw: old.saw, only: old.only || later.only, tried: [...old.tried, ...later.tried] });
      else if (!sent) {
        state.waits.set(key, old);
        state.records.set(key, record);
      }
      if (!sent && old.tried.length > 0) state.unsure = state.stale = true;
    }
    for (const [key, each] of fresh) state.waits.set(key, each);
    if (had) addTo(state, had, state.flight, state.begun);
    tell(state, null);
    readSoon();
    pump(state);
  }

  function begin(widget: string, id: string): State {
    const state: State = {
      id, widget, base: new Map(), known: false, mark: undefined, may: true, ahead: 0, readAt: null, keptAt: 0, error: null, noneSince: null, disk: false,
      waits: new Map(), flight: new Map(), sending: false, slow: false, lost: false, begun: false, loading: null, went: new Set(), anew: null, unsure: false, stale: true, old: false, turn: 0, most: Infinity, tries: 0, timer: null, roomTimer: null,
      listeners: new Set(), lookers: 0, sight: null, facts: '', records: new Map(), keeping: false,
      face: {
        id,
        get: () => sightOf(state),
        change: (ops, how) => change(state, ops, how),
        revive: () => revive(state),
        listen(listener) {
          state.listeners.add(listener);
          // on no dashboard, and nobody asked any more whether it is by now
          state.stale ||= state.error === 'none' && state.timer === null;
          if (state.stale) readSoon();
          return () => { state.listeners.delete(listener); };
        },
        look() {
          let looks = true;
          state.lookers += 1;
          if (state.stale) readSoon();
          lookOn();
          return () => {
            if (looks) state.lookers -= 1;
            looks = false;
          };
        },
      },
    };
    if (over) return state;
    states.set(`${id} ${widget}`, state);
    if (keeps) state.loading = load(state).catch(() => { state.loading = null; });
    readSoon();
    return state;
  }

  // the list of all of them

  let infos: readonly StoreInfo[] | null = null;
  let listing = false;
  let listAgain = false;
  let listTimer: unknown = null;
  const infoListeners = new Set<() => void>();
  function listAfter(ms: number): void {
    listTimer ??= after(ms, () => {
      listTimer = null;
      if (infoListeners.size > 0) void refresh();
    });
  }
  async function refresh(): Promise<void> {
    if (!over && way.can() === null) listAfter(CAN_MS);
    if (!reachable()) return;
    if (listing) { listAgain = true; return; }
    listing = true;
    const found = await way.list().catch(() => null);
    listing = false;
    if (over) return;
    if (found) {
      infos = found;
      for (const listener of [...infoListeners]) listener();
    } else if (infoListeners.size > 0) listAfter(LIST_MS);
    if (listAgain) {
      listAgain = false;
      void refresh();
    }
  }

  // the connection

  let awayTimer: unknown = null;
  /** From when it goes: every try that fails after that says once more that it is away. */
  function waitForWay(): void {
    if (patient) awayTimer ??= after(AWAY_MS, () => { awayTimer = null; patient = false; look(); });
  }
  if (!way.up()) waitForWay();

  const stops = [
    way.onNews((id) => {
      for (const state of states.values()) if (id === null || state.id === id) state.stale = true;
      if (id === null) {
        // it can also be that the hub has stores now, or none any more
        look();
        for (const state of states.values()) pump(state);
      }
      readSoon();
      if (infoListeners.size > 0) void refresh();
    }),
    way.onUp((up) => {
      if (!up) {
        waitForWay();
        return;
      }
      [unpaired, patient, readTries] = [false, true, 0];
      awayTimer = cancel(awayTimer);
      readTimer = cancel(readTimer);
      for (const state of states.values()) {
        state.timer = cancel(state.timer);
        Object.assign(state, { tries: 0, stale: true, old: true });
        pump(state);
      }
      look();
      readSoon();
      if (infoListeners.size > 0) void refresh();
    }),
    onVisible(() => {
      if (!visible()) return;
      for (const state of states.values()) state.old = true;
      if (way.lookMs > 0) for (const state of states.values()) if (state.lookers > 0) state.stale = true;
      readSoon();
    }),
  ];

  // what waited of any store goes, also of one that nothing on this page shows
  if (keeps) {
    disk.all(waitsOf(hub)).then((kept) => {
      for (const [name, raw] of kept) {
        const id = name.slice(waitsOf(hub).length).split(':')[0]!;
        const widget = isRecord(raw) ? raw['widget'] : null;
        if (typeof widget === 'string' && readWait(raw, widget) && !states.has(`${id} ${widget}`)) begin(widget, id);
      }
    }).catch(() => {});
  }

  function stop(): void {
    over = true;
    for (const end of stops) end();
    for (const handle of [...pending]) cancel(handle);
    for (const state of states.values()) for (const [, each] of [...state.flight, ...state.waits]) settle(each, 'waiting');
  }

  return {
    open: (widget, id) => (states.get(`${id} ${widget}`) ?? begin(widget, id)).face,
    infos: {
      get: () => infos,
      refresh: () => { void refresh(); },
      listen(listener) {
        infoListeners.add(listener);
        return () => { infoListeners.delete(listener); };
      },
    },
    async manage(op: StoreManage) {
      if (over) return 'refused';
      try {
        await way.manage(op);
      } catch (error) {
        return error instanceof StoreNo && error.why === 'not-allowed' ? 'refused' : 'unreachable';
      }
      for (const state of states.values()) state.stale = true;
      readSoon();
      void refresh();
      return 'ok';
    },
    renew(widget) {
      if (over) return;
      for (const state of states.values()) {
        if (state.widget !== widget) continue;
        for (const each of [...state.flight.values(), ...state.waits.values(), ...(state.anew?.waits.values() ?? [])]) each.past = true;
        if (state.anew) Object.assign(state.anew, { base: new Map(), mark: undefined });
        // an answer that is on its way is of before this
        Object.assign(state, {
          base: new Map(), known: false, mark: undefined, readAt: null, error: null, noneSince: null, tries: 0, timer: cancel(state.timer), stale: true, turn: state.turn + 1,
        });
        tell(state, null);
      }
      readSoon();
    },
    offered: () => ({ true: 'yes', false: 'no', null: 'wait' } as const)[String(way.can()) as 'true' | 'false' | 'null'],
    async forget() {
      // the stores of the browser itself are not of a hub
      if (!keeps) return;
      stop();
      const known = [...states.values()];
      states.clear();
      infos = null;
      for (const state of known) {
        Object.assign(state, { base: new Map(), known: false, mark: undefined, readAt: null, error: null, waits: new Map(), flight: new Map(), disk: false });
        tell(state, null);
      }
      // what was being written is, and then it goes
      await tail;
      for (const what of [`seen:${hub}:`, waitsOf(hub)]) await disk.remove(what).catch(() => {});
      await disk.change(askedKey(hub), () => undefined).catch(() => {});
    },
    stop,
  };
}
