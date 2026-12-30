import type { HubLayout } from '../../layout/types';
import type { LayoutEdit } from '../../layout/edit';
import { createStoreTabs, memoryDisk, openPageDisk, STORES_DB, type PageDisk, type StoreTabs } from '../../storage/page-disk';
import { createStoreClient, forgetStores, type StoreClientDeps } from '../../widgets/store-client';
import { createLocalStores } from '../../widgets/store-local';
import { storeRights, type StoreClient, type StoreTransport } from '../../widgets/stores';
import type { WidgetFile } from '../../widgets/widget-file';
import type { TakeFrom } from '../panels/take-lists';

// What the widgets on a page keep: on the hub, in this browser, or, in the example house, only as long as the page is open.
// One client for every hub, and none of it left of a hub that this browser is not paired with any more.

/** Where a browser keeps something for widgets, and how its tabs hear of each other. */
export interface StoreShelf { disk: PageDisk; tabs: StoreTabs }

/** The browser's own; a page that keeps nothing makes no database. */
export function browserShelf(storage: Pick<Storage, 'getItem' | 'setItem'>): StoreShelf {
  const tabs = createStoreTabs(storage, window);
  return { disk: openPageDisk(STORES_DB, undefined, tabs), tabs };
}

/** A page that unpairs does not wait longer than this before it starts anew. */
export const FORGET_MOST_MS = 2000;

export interface PageStoresDeps extends Pick<StoreClientDeps, 'now' | 'setTimeout' | 'clearTimeout' | 'visible' | 'onVisible'> {
  /** Absent: nothing outlives the page. */
  shelf: StoreShelf | undefined;
  /** The app on the hub, for a page that it served: null when it has no stores, absent for any other page. */
  served?: StoreTransport | null;
  /** The door of the app on the hub this browser is paired with. */
  synced?: { hub: string; way: StoreTransport } | undefined;
  /** The dashboards and the own widgets that are shown: they say what may be kept here. */
  layout(): HubLayout | undefined;
  widgets(): readonly WidgetFile[];
  edit(edit: LayoutEdit): boolean;
}

export interface PageStores {
  /** What the widgets of the hub that is shown keep; null: nothing can be kept there. */
  client(): StoreClient | null;
  /** For what this browser kept by itself before it was paired; the same object as long as the pairing lasts, null without one. */
  taking(): TakeFrom | null;
  /** The hub that is shown, `demo` for the example house, null for none. */
  follow(hub: string | null): void;
  /** The own widgets came, changed or went: another version of one gets nothing of what the page read for the one before. */
  widgetsChanged(): void;
  /** Takes away what is left of every hub but this one; null: this browser is paired with none. */
  keepOnly(hub: string | null): void;
  /**
   * The pairing is over: nothing of the hub stays, here or in the browser; what the browser kept by itself does. `released`:
   * waits until nobody uses it any more. Null when there is nothing to wait for.
   */
  forget(released: () => Promise<unknown>): Promise<void> | null;
}

export function createPageStores({ shelf, served, synced, layout, widgets, edit, ...around }: PageStoresDeps): PageStores {
  const disk = shelf?.disk ?? memoryDisk();
  const none = { client: null, taking: null };
  let now: { hub: string | null; client: ReturnType<typeof createStoreClient> | null; taking: TakeFrom | null } = { hub: null, ...none };
  /** The last client of a hub: it knows what was not written yet, also when the page shows that hub no more. */
  let last: StoreClient | null = null;
  let kept: string | null | undefined;
  /** The own widgets as they were last seen, each by what a tile calls it. */
  let versions = new Map<string, string>();
  const versionsNow = (): Map<string, string> => new Map(widgets().map((file) => [`own:${file.id}`, JSON.stringify(file)]));

  function open(hub: string): Pick<typeof now, 'client' | 'taking'> {
    const own = (where: 'here' | 'demo'): StoreTransport => createLocalStores({
      disk: where === 'demo' ? memoryDisk() : disk, hub: () => hub, where, layout, rights: (widget) => storeRights(widget, widgets()), now: around.now,
      ...(where === 'here' && shelf ? { tabs: shelf.tabs } : {}),
    });
    if (hub === 'demo') return { client: createStoreClient({ ...around, way: own('demo'), disk: memoryDisk(), hub }), taking: null };
    const shared = served === undefined ? (synced && synced.hub.toLowerCase() === hub ? synced.way : undefined) : served;
    if (shared === null) return none;
    const client = createStoreClient({ ...around, way: shared ?? own('here'), disk, hub });
    if (!shared) return { client, taking: null };
    last = client;
    return { client, taking: { hub, disk, stores: client, away: shared.where === 'away', edit } };
  }

  return {
    client: () => now.client,
    taking: () => now.taking,
    follow(hub) {
      if (hub === now.hub) return;
      now.client?.stop();
      now = hub === null ? { hub, ...none } : { hub, ...open(hub) };
      versions = versionsNow();
    },
    widgetsChanged() {
      const [before, after] = [versions, versionsNow()];
      versions = after;
      for (const widget of new Set([...before.keys(), ...after.keys()])) if (before.get(widget) !== after.get(widget)) now.client?.renew(widget);
    },
    keepOnly(hub) {
      const keep = hub?.toLowerCase() ?? null;
      if (keep === kept) return;
      kept = keep;
      void forgetStores(disk, keep).catch(() => {});
    },
    forget(released) {
      const client = last;
      if (client === null && !shelf?.tabs.there()) return null;
      last = null;
      // the same hub comes back only once the page was without one
      if (now.client === client) now = { ...now, ...none };
      const wiped = released().then(() => client?.forget()).then(() => forgetStores(disk, null)).catch(() => {});
      return Promise.race([wiped, new Promise<void>((done) => { around.setTimeout(done, FORGET_MOST_MS); })]);
    },
  };
}
