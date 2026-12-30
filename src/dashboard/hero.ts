import type { Capability, Device, HomeySnapshot } from '../homey/types';
import { findCapability, firstByBaseId, isHomeBattery } from '../recognition/recognize';
import type { CapRef, HeroSpec, HeroStat } from './types';

const byName = (locale: string) => (a: Device, b: Device): number => a.name.localeCompare(b.name, locale);

/** Preference: battery class, then the energy flag, then by name. Needs a state of charge to show. */
function pickBattery(devices: Device[], locale: string): Device | undefined {
  const rank = (d: Device) => (d.deviceClass === 'battery' ? 0 : d.energy.homeBattery ? 1 : 2);
  return devices
    .filter((d) => isHomeBattery(d) && findCapability(d, 'battery.soc') !== undefined)
    .sort((a, b) => rank(a) - rank(b) || byName(locale)(a, b))[0];
}

const ref = (device: Device, cap: Capability): CapRef => ({ deviceId: device.id, capabilityId: cap.id });

/**
 * Where the power comes from and goes to: the solar panel, the meter of the whole house, what tells the source of the
 * shore power, and what counts as the consumption, with a meter or without one.
 */
function powerOf(devices: Device[], battery: Device | undefined, locale: string): { solar?: CapRef; meter?: CapRef; shore?: CapRef; consumption?: CapRef } {
  const powered = (is: (device: Device) => boolean): CapRef | undefined => {
    const device = devices.find((d) => is(d) && firstByBaseId(d, 'measure_power'));
    return device && ref(device, firstByBaseId(device, 'measure_power')!);
  };
  const solar = powered((d) => d.deviceClass === 'solarpanel');
  const meter = powered((d) => d.energy.cumulative);
  const shoreOwner = battery && findCapability(battery, 'shore.state')
    ? battery
    : devices.filter((d) => d.id !== battery?.id && findCapability(d, 'shore.state')).sort(byName(locale))[0];
  // Without a cumulative meter, a separate shore device (such as a charger) also supplies the consumption.
  let consumption = meter;
  if (!consumption && shoreOwner && shoreOwner.id !== battery?.id && shoreOwner.id !== solar?.deviceId) {
    const power = shoreOwner.capabilityOrder.map((id) => shoreOwner.capabilities[id]).filter((c): c is Capability => c?.baseId === 'measure_power');
    const best = power.find((c) => c.id === 'measure_power') ?? power[0];
    if (best) consumption = ref(shoreOwner, best);
  }
  return {
    ...(solar ? { solar } : {}), ...(meter ? { meter } : {}), ...(consumption ? { consumption } : {}),
    ...(shoreOwner ? { shore: ref(shoreOwner, findCapability(shoreOwner, 'shore.state')!) } : {}),
  };
}

export function pickHero(snapshot: HomeySnapshot, locale = 'nl'): HeroSpec | null {
  const devices = Object.values(snapshot.devices);
  const battery = pickBattery(devices, locale);
  const soc = battery && findCapability(battery, 'battery.soc');
  const { solar, meter, shore, consumption } = powerOf(devices, battery, locale);

  if (battery && soc) {
    const timeToGo = findCapability(battery, 'battery.timeToGo');
    const stats: HeroStat[] = [];
    if (solar) stats.push({ role: 'solar', ref: solar });
    if (consumption) stats.push({ role: 'consumption', ref: consumption });
    if (shore) stats.push({ role: 'shore', ref: shore });
    if (solar && consumption) stats.push({ role: 'net' });
    return {
      kind: 'battery',
      deviceIds: solar ? [battery.id, solar.deviceId] : [battery.id],
      primary: ref(battery, soc),
      timeToGo: timeToGo ? ref(battery, timeToGo) : null,
      stats,
    };
  }
  if (solar) return { kind: 'solar', deviceIds: [solar.deviceId], primary: solar, timeToGo: null, stats: [] };
  if (meter) return { kind: 'consumption', deviceIds: [], primary: meter, timeToGo: null, stats: [] };
  return null;
}

/** The solar power and the consumption of the house, found as for the hero but also without a home battery; null when it lacks one. */
export function houseNet(snapshot: HomeySnapshot, locale = 'nl'): { solar: CapRef; consumption: CapRef } | null {
  const devices = Object.values(snapshot.devices);
  const { solar, consumption } = powerOf(devices, pickBattery(devices, locale), locale);
  return solar && consumption ? { solar, consumption } : null;
}

/** Every device the hero reads a value from, once: also the ones that keep their own tile, such as the device behind consumption. */
export function heroDeviceIds(hero: HeroSpec): string[] {
  const ids = new Set<string>([...hero.deviceIds, hero.primary.deviceId]);
  if (hero.timeToGo) ids.add(hero.timeToGo.deviceId);
  for (const stat of hero.stats) if (stat.role !== 'net') ids.add(stat.ref.deviceId);
  if (hero.line) ids.add(hero.line.deviceId);
  if (hero.net) for (const ref of [hero.net.solar, hero.net.consumption]) ids.add(ref.deviceId);
  return [...ids];
}

/** The solar and consumption readings the automatic hero of this hub finds, or null when it lacks one. */
export function netSources(hero: HeroSpec | null): { solar: CapRef; consumption: CapRef } | null {
  const of = (role: 'solar' | 'consumption'): CapRef | undefined => hero?.stats.flatMap((stat) => (stat.role === role ? [stat.ref] : []))[0];
  const solar = of('solar');
  const consumption = of('consumption');
  return solar && consumption ? { solar, consumption } : null;
}
