import { createWidgetStores, type WidgetStoresDeps } from '../../src/home-server/widget-stores';
import type { PlacedStore } from '../../src/widgets/stores';

/** The mark of a store by a number. */
export const storeId = (n: number): string => n.toString(16).padStart(32, '0');

/**
 * What widgets keep on a hub, with a folder in memory. `placed` and `rights` can be changed on the way: the stores on the
 * dashboards, and what each widget may.
 */
export async function hubStores(placed: PlacedStore[], more: Partial<WidgetStoresDeps> = {}) {
  const files = new Map<string, Buffer>();
  const rights: Record<string, { store: boolean; away: boolean }> = { list: { store: true, away: true } };
  const disk: WidgetStoresDeps['disk'] = {
    ready: async () => true, counts: () => {},
    read: async (path) => files.get(path) ?? null,
    write: async (path, bytes) => { files.set(path, Buffer.from(bytes)); return 'ok'; },
    remove: async (path) => { files.delete(path); },
    names: async () => [...files.keys()].map((path) => ({ name: path.slice('stores/'.length), at: Date.now() })),
  };
  let index: unknown;
  const stores = createWidgetStores({
    load: () => index, save: (next) => { index = structuredClone(next); }, boot: 'boot', disk, placed: () => placed, rights: (widget) => rights[widget] ?? { store: false, away: false },
    now: () => Date.now(), setTimeout: () => 0, clearTimeout: () => {}, ...more,
  });
  if (!await stores.ready) throw new Error('there are no stores');
  return { stores, placed, rights };
}
