import { houseNet } from '../../dashboard/hero';
import type { Device, HomeySnapshot } from '../../homey/types';
import type { Translate } from '../../i18n';
import { valueOf } from '../../value-text/evaluate';
import { createScope } from '../../value-text/scope';
import type { Slots } from '../../value-text/types';
import type { HouseFacts } from './live-look';

/** The house as the app knows it now; `slots`: which device is in each place of the theme on the page. */
export interface HouseNow { snapshot: HomeySnapshot | null; getDevice(id: string): Device | undefined; slots: Slots | undefined; t: Translate }

/** What a look that follows the house can ask of it: by the places of its theme, and worked out as in a text with values. */
export function createHouseFacts(now: () => HouseNow): HouseFacts {
  const number = (name: string): number | null => {
    const { snapshot, getDevice, slots, t } = now();
    // the whole house is only gone through for its net power
    const scope = createScope({ place: 'note', slots, now: new Date(), t, snapshot, getDevice, get net() { return snapshot && houseNet(snapshot, t.locale); } });
    const value = valueOf(scope.read(name));
    return typeof value === 'number' ? value : null;
  };
  return {
    lamp(slot) {
      const { getDevice, slots } = now();
      return slots && Object.hasOwn(slots, slot) ? getDevice(slots[slot]!.deviceId) : undefined;
    },
    read: (slot, prop) => number(`${slot}.${prop}`),
    net: () => number('net'),
  };
}
