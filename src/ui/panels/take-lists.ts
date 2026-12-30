import { LitElement, css, html, nothing, type PropertyValues } from 'lit';
import { roomTitleKey } from '../../dashboard/types';
import { t as dutch, type MessageKey, type Translate } from '../../i18n';
import { newLayoutId, type LayoutEdit } from '../../layout/edit';
import type { DashboardLayout, HubLayout, SectionLayout, TileLayout } from '../../layout/types';
import type { PageDisk } from '../../storage/page-disk';
import { joinRows, LIST_LIMITS, listView, rowKey, type ListView } from '../../widgets/list';
import { askedKey } from '../../widgets/store-client';
import { dropKept, keptStores, type KeptStore } from '../../widgets/store-local';
import { newStoreId, placedStores, readMark, storeBytes, type StoreChange, type StoreClient, type StoreInfo, type StoreReason, type StoreSight, type WidgetStore } from '../../widgets/stores';
import { boardTitle } from '../model/board-names';
import { apart, sectionName, storeTiles } from '../model/store-places';
import { sharedStyles } from '../parts/shared-styles';
import '../parts/button';
import '../parts/dialog';
import '../parts/note';
import '../parts/radio-list';

/** A list that this browser kept by itself, with what is on it. */
export interface KeptList { kept: KeptStore; name: string; view: ListView }
/** What can be done with them: to a list on a dashboard of the hub, or to a new one on `fresh`. */
export interface Takeable { lists: KeptList[]; into: { id: string; name: string }[]; fresh: DashboardLayout | null }

/** What is on a list, however it is kept. */
const viewOf = ({ doc }: KeptStore): ListView =>
  listView({ bytes: storeBytes(doc), entries: new Map(Object.entries(doc.entries).map(([key, entry]) => [key, { ...entry, waiting: false }])) });
const rowsOf = ({ open, done }: ListView) => [...open, ...done];

/** Whether a dashboard can take one more tile, or a section with it. */
const takesTiles = ({ arrangement }: DashboardLayout): boolean => arrangement?.kind !== 'panel' && arrangement?.kind !== 'pages';
/** The last section that everybody sees whole: a new list in one that is folded or that comes and goes would not be found. */
const lastSection = ({ sections }: DashboardLayout): SectionLayout | undefined => sections?.filter(({ kind, folded, show }) => kind !== 'hero' && !folded && !show?.length).at(-1);

/**
 * What to ask about the lists that this browser kept by itself, once it is paired and the hub answered; null when there is
 * nothing to ask: no list with lines, or nowhere to take one.
 */
export function takeable({ kept, layout, infos, boardId, mayArrange, away }: {
  kept: readonly KeptStore[]; layout: HubLayout; infos: readonly StoreInfo[]; boardId: string | null; mayArrange: boolean; away: boolean;
}): Takeable | null {
  const lists = kept.filter(({ widget }) => widget === 'list').map((one) => ({ kept: one, name: one.name.trim(), view: viewOf(one) })).filter(({ view }) => rowsOf(view).length > 0);
  // one of which nothing is known stands on a dashboard, and nobody wrote on it yet
  const into = placedStores(layout).filter(({ id, widget }) => {
    const info = infos.find((each) => each.id === id);
    return widget === 'list' && (!info || (info.widget === 'list' && info.removed === undefined && !info.unreadable && !info.missing && !info.closed && (info.away || !away)));
  }).map(({ id, title }) => ({ id, name: title }));
  const boards = mayArrange ? layout.dashboards.filter(takesTiles) : [];
  const fresh = boards.find(({ id }) => id === boardId) ?? boards[0] ?? null;
  return lists.length > 0 && (into.length > 0 || fresh) ? { lists, into, fresh } : null;
}

/** The start of a line, as long as a word that is offered may be. */
const startOf = (text: string): string => ([...text].length > LIST_LIMITS.word ? `${[...text].slice(0, LIST_LIMITS.word).join('').trim()}…` : text);

/** New lists on a dashboard, in its last section or in a new one. */
function placing(board: DashboardLayout, lists: readonly { store: string; name: string }[], t: Translate): LayoutEdit {
  const tiles = lists.map(({ store, name }): TileLayout => {
    const id = newLayoutId('t');
    return { id, spec: { kind: 'widget', id, size: 'wide', widget: 'list', settings: { ...(name === '' ? {} : { title: name }), store } }, size: 'wide', label: null, icon: null, source: 'device' };
  });
  const last = lastSection(board);
  if (last) return { type: 'add-tiles', dashboardId: board.id, sectionId: last.id, tiles };
  const section: SectionLayout = { id: `own:${newLayoutId('s')}`, kind: 'own', column: 'right', name: t('stores.take.section'), icon: 'checklist', tiles, hero: null };
  return { type: 'add-section', dashboardId: board.id, section, index: Infinity };
}

/** Of a list that goes along: to which one on the hub, the lines that arrived there with the mark of the last of them, and that somebody heard that it cannot be now. */
interface Take { into: string; done: string[]; at?: string; told?: true }
/** That this browser was asked since it was paired, what still goes along, and which lists it has to be asked about once more. */
interface Asked { version: 1; takes: Record<string, Take>; again?: string[] }
/** What goes along on this page now. `placed`: where it goes to is on a dashboard, as far as this page saw. */
interface Going { kept: KeptStore; view: ListView; into: string; done: Set<string>; at: string | undefined; told: boolean; placed: boolean; stop(): void }

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const asking = (takes: Record<string, Take>, again: readonly string[]): Asked => ({ version: 1, takes, ...(again.length > 0 ? { again: [...again] } : {}) });
/** Null: it was not asked yet. */
function readAsked(raw: unknown): Asked | null {
  if (raw === undefined) return null;
  const { takes, again } = isRecord(raw) && raw['version'] === 1 ? raw : {};
  const isTake = (entry: [string, unknown]): entry is [string, Take] => isRecord(entry[1]) && typeof entry[1]['into'] === 'string' && Array.isArray(entry[1]['done']);
  return asking(Object.fromEntries(Object.entries(isRecord(takes) ? takes : {}).filter(isTake)), Array.isArray(again) ? again.filter((id) => typeof id === 'string') : []);
}
/** Which of these lists there still has to be an answer about. */
const unasked = (asked: Asked | null, ids: readonly string[]): string[] => ids.filter((id) => !asked || asked.again?.includes(id));

/** What this needs of a browser that is paired: the hub, where it keeps things, and its layout. */
export interface TakeFrom {
  hub: string;
  disk: PageDisk;
  stores: StoreClient;
  /** Paired from outside: only lists that may be changed there can take something. */
  away: boolean;
  /** Changes the dashboards; false when that could not be. */
  edit(edit: LayoutEdit): boolean;
}

/** Takes lines that never arrived off a list again, so that they are not there as well when it is back; also those that are still read from the disk. */
function takeBack(store: WidgetStore, view: ListView): () => void {
  const keys = rowsOf(view).map(({ id }) => rowKey(id));
  const look = (): void => {
    const { entries } = store.get();
    const waiting = keys.filter((key) => entries.get(key)?.rev === 0);
    if (waiting.length > 0) void store.change(waiting.map((key) => ({ remove: key })));
  };
  const stop = store.listen(look);
  look();
  return stop;
}

/** Why the lines of a list cannot go: they were refused, or there is nothing to read where they would go. */
type Refusal = StoreReason | 'missing' | 'unreadable';

/**
 * Brings the lines of lists to one on the hub, and goes on until every one of them arrived. `fresh`: it was made just now, so
 * nothing has to be read first. A list that was taken away, or that cannot be read, can be back later: then they go after all.
 * Returns what stops it.
 */
function bring(store: WidgetStore, lists: readonly { view: ListView; done: ReadonlySet<string> }[], fresh: boolean, heard: { arrived(rows: string[]): void; refused(why: Refusal): void }): () => void {
  const left = new Set(lists.flatMap(({ view, done }) => rowsOf(view).map(({ id }) => id).filter((id) => !done.has(id))));
  const others = lists.map(({ view }): ListView => ({ ...view, open: view.open.filter(({ id }) => left.has(id)), done: view.done.filter(({ id }) => left.has(id)) }));
  let [sent, over] = [false, false];
  let stop = (): void => {};
  const end = (): void => { over = true; stop(); };
  const refused = (why: StoreReason): void => {
    if (over) return;
    // one that was taken away can be put back
    if (why !== 'gone') end();
    heard.refused(why);
  };
  async function send(): Promise<void> {
    sent = true;
    const ops = joinRows(listView(store.get()), others);
    if (!ops) return refused('full');
    // a refusal that comes later is told to who listens; a line that is there already is no refusal
    const why = (await store.change(ops, { soon: true })).find((said) => said !== 'ok' && said !== 'waiting' && said !== 'conflict');
    if (why) refused(why);
  }
  const look = (sight: StoreSight, change: StoreChange | null): void => {
    if (over) return;
    const { stand } = sight;
    if (stand === 'gone' || stand === 'missing' || stand === 'unreadable') {
      // of one that was taken away nothing waits any more
      if (stand === 'gone') sent = false;
      heard.refused(stand);
      return;
    }
    if (!sent) {
      if (fresh || stand === 'ready') void send();
      return;
    }
    const arrived = [...left].filter((id) => {
      const entry = sight.entries.get(rowKey(id));
      // the hub has it, or somebody took it off the list again
      return entry ? entry.rev > 0 : change?.reason === undefined && change?.keys.includes(rowKey(id));
    });
    for (const id of arrived) left.delete(id);
    if (arrived.length > 0) heard.arrived(arrived);
    if (left.size === 0) {
      end();
      // where the words changed elsewhere meanwhile, those stayed: once more, with them
      queueMicrotask(() => {
        const words = joinRows(listView(store.get()), others.map((view) => ({ ...view, open: [], done: [] })));
        if (words?.length) void store.change(words);
      });
    } else if (change?.reason && change.reason !== 'conflict' && [...left].some((id) => change.keys.includes(rowKey(id)))) refused(change.reason);
  };
  stop = store.listen(look);
  look(store.get(), null);
  return end;
}

const REFUSED = { full: 'list.full', 'too-big': 'list.full', 'house-full': 'list.houseFull', gone: 'list.gone', 'not-allowed': 'list.refused', conflict: 'list.refused', missing: 'list.missing', unreadable: 'list.unreadable' } as const satisfies Record<Refusal, MessageKey>;
const [INTO, FRESH, NOT] = ['into:', 'fresh', 'not'];

const isDone = ({ view, done }: Going): boolean => rowsOf(view).every(({ id }) => done.has(id));
/** How soon to ask again whether the hub has on its disk what arrived: later every time, up to the most. */
const SAVED_MS = 500;
const SAVED_MOST = 30_000;

/**
 * Asks once, after a browser was paired, whether the lists that it kept by itself go along to the hub, and brings them there.
 * Only when the place where one would go is on no dashboard any more, that one is asked about again.
 * What does not go along stays in the browser, and is there again once it is unpaired. Says what became of it with `told`,
 * a text.
 */
export class MhTakeLists extends LitElement {
  static override properties = {
    t: { attribute: false },
    from: { attribute: false },
    layout: { attribute: false },
    boardId: { attribute: false },
    mayArrange: { attribute: false },
    held: { type: Boolean },
    open: { type: Boolean, reflect: true },
    ways: { state: true },
    chosen: { state: true },
    trouble: { state: true },
  };

  declare t: Translate;
  /** Null as long as this browser is not paired with a hub. */
  declare from: TakeFrom | null;
  /** The dashboards of the hub; null until it answered. */
  declare layout: HubLayout | null;
  /** The dashboard that is open: a new list comes there. */
  declare boardId: string | null;
  declare mayArrange: boolean;
  /** Something else asks for attention: the question waits. */
  declare held: boolean;
  /** The question is there. */
  declare open: boolean;
  declare ways: Takeable | null;
  declare chosen: ReadonlyMap<string, string>;
  declare trouble: string | null;
  /** What there is to ask about, from when it was read until there was an answer. */
  private kept: readonly KeptStore[] | null = null;
  /** What stops with the question. */
  private stops: (() => void)[] = [];
  private going: Going[] = [];
  /** To ask once more what the hub has on its disk. */
  private timer: ReturnType<typeof setTimeout> | undefined;
  private wait = SAVED_MS;
  /** Goes up whenever it stops: what was still being read then is for nobody any more. */
  private turn = 0;
  /** One change of what is remembered after the other. */
  private tail: Promise<unknown> = Promise.resolve();

  constructor() {
    super();
    this.t = dutch;
    this.from = null;
    this.layout = null;
    this.boardId = null;
    this.mayArrange = false;
    this.held = false;
    this.open = false;
    this.ways = null;
    this.chosen = new Map();
    this.trouble = null;
  }

  static override styles = [sharedStyles, css`
    :host { display: contents; }
    p { margin: 0; }
    .list { margin-top: var(--space-16); }
    h3 { margin: 0; font-size: var(--type-label-m-size); line-height: var(--type-label-m-line); color: var(--c-on-surface); overflow-wrap: anywhere; }
    mh-radio-list { margin-top: var(--space-8); color: var(--c-on-surface); }
    mh-note, .help { margin-top: var(--space-12); }
    .help { font-size: var(--type-body-s-size); line-height: var(--type-body-s-line); }
  `];

  protected override willUpdate(changed: PropertyValues<this>): void {
    if (changed.has('from')) {
      this.end();
      if (this.from) this.begin(this.from).catch(() => { /* what cannot be read now is there the next time */ });
    } else if (changed.has('layout') || changed.has('boardId') || changed.has('mayArrange') || changed.has('held')) {
      this.look();
      if (changed.has('layout')) void this.miss();
    }
  }

  protected override updated(changed: PropertyValues<this>): void {
    if (changed.has('open') && this.open) void this.focusFirst();
  }
  /** On the first choice, once it is drawn: that is after the dialog, which had nothing to give the focus to. */
  private async focusFirst(): Promise<void> {
    const first = this.shadowRoot!.querySelector('mh-radio-list');
    await first?.updateComplete;
    if (this.open) first?.focus();
  }

  override connectedCallback(): void {
    super.connectedCallback();
    // it stopped when it went off the page
    if (this.hasUpdated && this.from) this.requestUpdate('from', null);
  }
  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this.end();
  }

  private end(): void {
    this.turn += 1;
    for (const { stop } of this.going.splice(0)) stop();
    clearTimeout(this.timer);
    this.timer = undefined;
    this.close();
  }
  /** The question goes. */
  private close(): void {
    for (const stop of this.stops.splice(0)) stop();
    this.kept = null;
    this.open = false;
    this.trouble = null;
  }

  private async begin(from: TakeFrom): Promise<void> {
    const { turn } = this;
    const kept = (await keptStores(from.disk, from.hub, Date.now())).filter(({ widget }) => widget === 'list');
    if (kept.length === 0 || this.turn !== turn) return;
    const asked = readAsked(await from.disk.get(askedKey(from.hub)));
    if (this.turn !== turn) return;
    if (asked) this.carry(from, kept, asked.takes);
    const ids = unasked(asked, kept.map(({ id }) => id));
    this.ask(from, kept.filter(({ id }) => ids.includes(id)));
  }

  /** Asks about these, with what it asks about already. */
  private ask(from: TakeFrom, lists: readonly KeptStore[]): void {
    if (lists.length === 0) return;
    if (!this.kept) this.stops.push(from.stores.infos.listen(() => this.look()));
    this.kept = [...this.kept ?? [], ...lists];
    from.stores.infos.refresh();
    this.look();
  }

  /** Asks, as soon as the hub said what there is; what changes while it is asked changes the choices. */
  private look(): void {
    const { from, layout, kept } = this;
    const infos = from?.stores.infos.get() ?? null;
    if (!from || !kept || !layout || !infos || (this.held && !this.open)) return;
    const ways = takeable({ kept, layout, infos, boardId: this.boardId, mayArrange: this.mayArrange, away: from.away });
    if (!ways) {
      // nothing to choose from: they stay where they are, and the next page looks again
      this.close();
      return;
    }
    this.ways = ways;
    if (this.open) return;
    this.chosen = new Map();
    this.open = true;
    // read by the time there is an answer
    for (const { id } of ways.into) this.stops.push(from.stores.open('list', id).listen(() => {}));
  }

  private optionsOf({ into, fresh }: Takeable): { id: string; label: string }[] {
    const { t, layout } = this;
    // where each stands first
    const placed = into.map(({ id, name }) => ({ name, place: layout ? storeTiles(layout, { id, widget: 'list' })[0] : undefined }));
    const names = apart(placed, ({ name }) => name || t('widget.list'), [({ place }) => (place ? boardTitle(place.board, t) : ''), ({ place }) => (place ? sectionName(place.section, t) : '')]);
    return [
      ...into.map(({ id }, at) => ({ id: INTO + id, label: t('stores.take.into', { name: names[at]! }) })),
      ...(fresh ? [{ id: FRESH!, label: t('stores.take.fresh', { board: boardTitle(fresh, t) }) }] : []),
      { id: NOT!, label: t('stores.take.not') },
    ];
  }
  /** What was chosen for a list; until then the same one, one of that name, a new one, or the first. */
  private choiceOf({ kept, name }: KeptList, ways: Takeable): string {
    const chosen = this.chosen.get(kept.id);
    const options = this.optionsOf(ways);
    if (chosen !== undefined && options.some(({ id }) => id === chosen)) return chosen;
    const same = ways.into.find(({ id }) => id === kept.id) ?? ways.into.find((one) => name !== '' && one.name.toLowerCase() === name.toLowerCase());
    return same ? INTO + same.id : ways.fresh ? FRESH! : options[0]!.id;
  }

  private async answer(along: boolean): Promise<void> {
    const { from, ways, t, turn } = this;
    if (!from || !ways || !this.open) return;
    const chosen = along ? ways.lists.map((list) => ({ list, choice: this.choiceOf(list, ways) })).filter(({ choice }) => choice !== NOT) : [];
    const takes = new Map(chosen.map(({ list, choice }) => [list, choice === FRESH ? newStoreId() : choice.slice(INTO!.length)]));
    // a list that was read already tells whether it all fits
    const fits = [...new Set(takes.values())].every((into) => {
      const sight = ways.into.some(({ id }) => id === into) ? from.stores.open('list', into).get() : null;
      return sight?.stand !== 'ready' || joinRows(listView(sight), [...takes].flatMap(([{ view }, to]) => (to === into ? [view] : []))) !== null;
    });
    if (!fits) {
      this.trouble = t('list.full');
      return;
    }
    // another tab can have had the answer already
    const ids = ways.lists.map(({ kept }) => kept.id);
    const isOpen = (raw: unknown): boolean => unasked(readAsked(raw), ids).length > 0;
    const open = await from.disk.get(askedKey(from.hub)).then(isOpen, () => true);
    if (this.turn !== turn || !this.open) return;
    const made = chosen.flatMap(({ list, choice }) => (choice === FRESH ? [{ store: takes.get(list)!, name: list.name }] : []));
    if (open && made.length > 0 && !from.edit(placing(ways.fresh!, made, t))) {
      this.trouble = t('edit.full');
      return;
    }
    const noted = Object.fromEntries([...takes].map(([{ kept }, into]): [string, Take] => [kept.id, { into, done: [] }]));
    const kept = this.kept!;
    this.close();
    if (!open) return;
    // noted before anything goes: a page that closes halfway goes on with it the next time
    let first = true;
    await from.disk.change(askedKey(from.hub), (raw) => {
      first = isOpen(raw);
      const before = readAsked(raw);
      return first ? asking({ ...before?.takes, ...noted }, (before?.again ?? []).filter((id) => !ids.includes(id))) : raw;
    }).catch(() => {});
    if (first && this.turn === turn) this.carry(from, kept, noted, new Set(made.map(({ store }) => store)));
  }

  /** Takes them to the hub. `fresh`: which of the lists there were made just now. */
  private carry(from: TakeFrom, kept: readonly KeptStore[], takes: Record<string, Take>, fresh: ReadonlySet<string> = new Set()): void {
    const lists = kept.flatMap((one): Going[] => {
      const take = takes[one.id];
      return take ? [{ kept: one, view: viewOf(one), into: take.into, done: new Set(take.done), at: take.at, told: take.told === true, placed: !fresh.has(take.into), stop: () => {} }] : [];
    });
    this.going.push(...lists);
    for (const into of new Set(lists.map((list) => list.into))) this.bring(from, lists.filter((list) => list.into === into), fresh.has(into));
    void this.miss();
    this.check();
  }

  /** Brings lists to the same one on the hub. */
  private bring(from: TakeFrom, lists: readonly Going[], fresh: boolean): void {
    const { stores } = from;
    const store = stores.open('list', lists[0]!.into);
    const open = lists.filter((list) => !isDone(list));
    // looked at before the lines are: those count from the start of the hub that has them
    const stops = [store.listen(() => this.check()), stores.infos.listen(() => this.check())];
    if (open.length > 0) {
      stops.push(bring(store, open, fresh, {
        arrived: (rows) => {
          const at = store.get().mark;
          for (const list of open.filter((each) => !isDone(each))) {
            const mine = rowsOf(list.view).map(({ id }) => id).filter((id) => rows.includes(id));
            if (mine.length === 0) continue;
            for (const id of mine) list.done.add(id);
            list.at = at;
            void this.remember(from, list, { done: [...list.done], ...(at === undefined ? {} : { at }) });
          }
          stores.infos.refresh();
          this.check();
        },
        // what did not arrive stays here, and goes the next time
        refused: (why) => this.refuse(from, open, REFUSED[why]),
      }));
    }
    const stop = (): void => { for (const each of stops) each(); };
    for (const list of lists) list.stop = stop;
  }

  /** Says why something cannot be now: once for each list, on whatever page it is heard first. */
  private refuse(from: TakeFrom, lists: readonly Going[], key: typeof REFUSED[Refusal] | 'list.disk'): void {
    const untold = lists.filter(({ told }) => !told);
    if (untold.length === 0) return;
    this.tell(key, { n: untold.reduce((sum, { view }) => sum + rowsOf(view).length, 0) });
    for (const list of untold) {
      list.told = true;
      void this.remember(from, list, { told: true });
    }
  }

  /**
   * Lets go of what is here once the hub has it on its disk: until then it is gone there when the hub stops just like that. When
   * the hub started again in between, what it has no more goes once more.
   */
  private check(): void {
    const { from } = this;
    if (!from) return;
    const infos = from.stores.infos.get() ?? [];
    for (const into of new Set(this.going.map((list) => list.into))) {
      const here = this.going.filter((list) => list.into === into);
      const seen = readMark(from.stores.open('list', into).get().mark);
      if (seen && here.some(({ done, at }) => done.size > 0 && readMark(at)?.start !== seen.start)) {
        for (const list of here) {
          list.stop();
          list.done.clear();
        }
        this.bring(from, here, false);
        continue;
      }
      const info = infos.find(({ id }) => id === into);
      const saved = readMark(info?.saved);
      const arrived = here.filter(isDone);
      for (const list of arrived) {
        const at = readMark(list.at);
        if (list.done.size === 0 || (at && saved && at.start === saved.start && at.rev <= saved.rev)) this.finish(from, list);
      }
      if (info?.disk) this.refuse(from, arrived.filter((list) => this.going.includes(list)), 'list.disk');
    }
    if (!this.going.some(isDone)) {
      clearTimeout(this.timer);
      [this.timer, this.wait] = [undefined, SAVED_MS];
    } else {
      this.timer ??= setTimeout(() => {
        this.timer = undefined;
        this.wait = Math.min(this.wait * 2, SAVED_MOST);
        from.stores.infos.refresh();
        this.check();
      }, this.wait);
    }
  }

  private finish(from: TakeFrom, list: Going): void {
    this.going = this.going.filter((each) => each !== list);
    if (!this.going.some(({ stop }) => stop === list.stop)) list.stop();
    const last = this.going.length === 0;
    void this.remember(from, list, null, () => dropKept(from.disk, from.hub, list.kept)).then(() => { if (last && this.from === from) this.tell('stores.take.done'); });
  }

  /** Nothing can arrive on a list that is on no dashboard any more: what would go there is asked about again. */
  private async miss(): Promise<void> {
    const { from, layout, turn } = this;
    if (!from || !layout || this.going.length === 0) return;
    const there = new Set(placedStores(layout).flatMap(({ id, widget }) => (widget === 'list' ? [id] : [])));
    for (const list of this.going) list.placed ||= there.has(list.into);
    const missed = this.going.filter((list) => list.placed && !there.has(list.into) && !isDone(list));
    if (missed.length === 0) return;
    this.going = this.going.filter((list) => !missed.includes(list));
    for (const { stop } of missed) stop();
    let ids = missed.map(({ kept }) => kept.id);
    await this.note(from, ({ takes, again = [] }) => {
      // another tab can have found it already, and have had an answer
      const here = missed.filter(({ kept: { id }, into }) => takes[id]?.into === into).map(({ kept }) => kept.id);
      const now = asking(Object.fromEntries(Object.entries(takes).filter(([id]) => !here.includes(id))), [...again, ...here]);
      ids = unasked(now, ids);
      return now;
    });
    if (this.turn !== turn) return;
    for (const { into, view } of missed) this.stops.push(takeBack(from.stores.open('list', into), view));
    this.ask(from, missed.map(({ kept }) => kept).filter(({ id }) => ids.includes(id)));
  }

  /** Notes something of what goes along; null: the hub has all of it, after `first`. */
  private remember(from: TakeFrom, { kept: { id } }: Going, what: Partial<Take> | null, first?: () => Promise<void>): Promise<unknown> {
    return this.note(from, (asked) => {
      const { [id]: take, ...others } = asked.takes;
      return take ? asking(what ? { ...others, [id]: { ...take, ...what } } : others, asked.again ?? []) : asked;
    }, first);
  }
  /** Changes what is noted, one after the other. After it was unpaired there is nothing to note it with. */
  private note({ disk, hub }: TakeFrom, change: (asked: Asked) => Asked, first: () => Promise<void> = async () => {}): Promise<unknown> {
    this.tail = this.tail.then(first).then(() => disk.change(askedKey(hub), (raw) => {
      const asked = readAsked(raw);
      return asked ? change(asked) : raw;
    })).catch(() => {});
    return this.tail;
  }

  private tell(key: MessageKey, values?: Parameters<Translate>[1]): void {
    this.dispatchEvent(new CustomEvent('told', { detail: this.t(key, values), bubbles: true, composed: true }));
  }

  private renderList(list: KeptList, name: string, ways: Takeable) {
    const n = rowsOf(list.view).length;
    const words = this.t(n === 1 ? 'stores.take.rowsOne' : 'stores.take.rows', { name, n });
    return html`<div class="list"><h3 aria-hidden="true">${words}</h3>
      <mh-radio-list label=${words} .options=${this.optionsOf(ways)} value=${this.choiceOf(list, ways)}
        @change=${(event: CustomEvent<{ value: string }>) => { event.stopPropagation(); this.trouble = null; this.chosen = new Map(this.chosen).set(list.kept.id, event.detail.value); }}></mh-radio-list></div>`;
  }

  override render() {
    const { t, ways } = this;
    if (!ways) return nothing;
    const names = apart(ways.lists, ({ name }) => name || t('widget.list'), [({ view }) => startOf(rowsOf(view)[0]!.text)]);
    // the Overzicht that arranges itself does so no more once something of its own is on it
    const arranged = ways.fresh?.sections === null && ways.lists.some((list) => this.choiceOf(list, ways) === FRESH) ? ways.fresh : null;
    return html`<mh-dialog form ?open=${this.open} heading=${t('stores.take.title')} @cancel=${(event: CustomEvent<{ by: 'key' | 'scrim' }>) => {
      event.stopPropagation();
      // it is asked only once: a tap beside it is no answer
      if (event.detail.by === 'key') void this.answer(false);
    }}>
      <p>${t('stores.take.text')}</p>
      ${ways.lists.map((list, at) => this.renderList(list, names[at]!, ways))}
      ${arranged ? html`<mh-note icon="info">${t('stores.take.arranged', { board: boardTitle(arranged, t) })}</mh-note>` : nothing}
      ${this.trouble === null ? nothing : html`<mh-note icon="error" tone="error" role="alert">${this.trouble}</mh-note>`}
      <p class="help">${t('stores.take.kept')}</p>
      <mh-button slot="actions" variant="text" @click=${() => { void this.answer(false); }}>${t('stores.take.later')}</mh-button>
      <mh-button slot="actions" @click=${() => { void this.answer(true); }}>${t('stores.take.ok')}</mh-button>
    </mh-dialog>`;
  }
}

if (!customElements.get('mh-take-lists')) customElements.define('mh-take-lists', MhTakeLists);

declare global {
  interface HTMLElementTagNameMap { 'mh-take-lists': MhTakeLists }
}
