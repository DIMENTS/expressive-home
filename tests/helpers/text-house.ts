import type { Device } from '../../src/homey/types';
import type { ZoneGroup } from '../../src/ui/model/device-list';
import type { MhDeviceList } from '../../src/ui/panels/device-list';
import { cap, device, snapshot } from './build';
import { deep, deepAll } from './deep';
import { settle } from './mount';
import { fakeContext } from './ui-context';

const zone = (id: string, name: string) => ({ id, name, parentId: null });

/** A house with a few devices to put in a text: one with two values, a battery, a lamp that is on, and what a test adds. */
export function textHouse(more: Device[] = []) {
  const devices = [
    device({ id: 'out', name: 'Buitensensor', zoneId: 'garden', deviceClass: 'sensor', caps: [cap('measure_temperature', { title: 'Temperatuur', units: '°C', value: 11.4, decimals: 1 }), cap('measure_humidity', { title: 'Vochtigheid', units: '%', value: 78 })] }),
    device({ id: 'accu', name: 'Accu', zoneId: 'garage', deviceClass: 'battery', energy: { cumulative: false, homeBattery: true }, caps: [cap('measure_battery', { title: 'Lading', units: '%', value: 76 })] }),
    device({ id: 'lamp', name: 'Leeslamp', deviceClass: 'light', caps: [cap('onoff', { title: 'Aan', type: 'boolean', setable: true, value: true }), cap('dim', { title: 'Dimmen', setable: true, min: 0, max: 1, value: 0.8 })] }),
    ...more,
  ];
  const fake = fakeContext(devices);
  fake.store.load(snapshot(devices, { zones: { garden: zone('garden', 'Tuin'), garage: zone('garage', 'Garage') } }));
  fake.flush();
  /** A value of a device changes, and the page hears of it. */
  const change = (deviceId: string, capabilityId: string, value: number | boolean): void => {
    fake.store.apply({ type: 'capability', deviceId, capabilityId, value, at: null });
    fake.flush();
  };
  return { ...fake, change };
}

export const words = (element: Node | null | undefined): string => (element?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** The names of the devices in the list to choose from. */
export const offered = (root: ParentNode): string[] => (deep(root, 'mh-device-list') as MhDeviceList).groups.flatMap((group: ZoneGroup) => group.devices.map(({ name }) => name));

/** Unfolds a device in the list and takes one of its values, or the device by itself. */
export async function pickDevice(root: ParentNode, deviceId: string, capabilityId?: string): Promise<void> {
  const list = deep(root, 'mh-device-list') as MhDeviceList;
  list.shadowRoot!.querySelector<HTMLElement>(`[data-device="${deviceId}"] .row-main`)!.click();
  await settle(list);
  list.shadowRoot!.querySelector<HTMLElement>(`${capabilityId ? `[data-value="${capabilityId}"]` : '[data-main]'} mh-button`)!.click();
}

/** The button of ours with that text or name. */
export const buttonIn = (root: ParentNode, name: string): HTMLElement & { disabled: boolean } => {
  const found = deepAll(root, 'mh-button').find((one) => one.getAttribute('label') === name || words(one) === name);
  if (!found) throw new Error(`no button ${name}`);
  return found as HTMLElement & { disabled: boolean };
};
