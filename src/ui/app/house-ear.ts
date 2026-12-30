import { houseNet } from '../../dashboard/hero';
import type { Store } from '../../state/store';
import type { Slots } from '../../value-text/types';
import type { LivePlan } from './live-look';

// Which devices of the house the colours of the page hang on, so that of those is heard and of no other one.

type Followed = Pick<LivePlan, 'values' | 'lamps' | 'draft'>;

/** The devices in the places that are followed, and for the net power of the house the ones that it is worked out from. */
function devicesOf({ values, lamps = [] }: Followed, slots: Slots, store: Pick<Store, 'getSnapshot'>): string[] {
  const all = Object.values(values);
  const places = [...lamps, ...all.flatMap(({ slot }) => slot ?? [])];
  const snapshot = all.some(({ source, slot }) => source === 'value' && slot === undefined) ? store.getSnapshot() : null;
  const net = snapshot && houseNet(snapshot);
  return [...new Set([...places.flatMap((place) => (Object.hasOwn(slots, place) ? [slots[place]!.deviceId] : [])), ...(net ? [net.solar.deviceId, net.consumption.deviceId] : [])])];
}

/** Tells each time something of what the page follows of the house changes, and when any of it comes or goes. */
export function createHouseEar(store: Pick<Store, 'getSnapshot' | 'subscribeDevice' | 'subscribeStructure'>, tell: () => void) {
  let last: { plan: Followed; slots: Slots } | null = null;
  let heard: { ids: string; stops: (() => void)[] } = { ids: '', stops: [] };
  let stopHouse: (() => void) | null = null;

  function listen(ids: readonly string[]): void {
    const key = ids.join(' ');
    if (key === heard.ids) return;
    for (const stop of heard.stops) stop();
    heard = { ids: key, stops: ids.map((id) => store.subscribeDevice(id, tell)) };
  }

  /** From now on of what this plan follows, with these devices in the places of its theme; null: of nothing. */
  function hear(plan: Followed | null, slots: Slots = {}): void {
    if (plan === (last?.plan ?? null) && (plan === null || slots === last!.slots)) return;
    const wanted = plan && !plan.draft && ((plan.lamps?.length ?? 0) > 0 || Object.values(plan.values).some(({ source }) => source === 'lamp' || source === 'value')) ? plan : null;
    last = plan && { plan, slots };
    if (!wanted) {
      stopHouse?.();
      stopHouse = null;
      listen([]);
      return;
    }
    stopHouse ??= store.subscribeStructure(() => {
      if (last) listen(devicesOf(last.plan, last.slots, store));
      tell();
    });
    listen(devicesOf(wanted, slots, store));
  }

  return { hear };
}

export type HouseEar = ReturnType<typeof createHouseEar>;
