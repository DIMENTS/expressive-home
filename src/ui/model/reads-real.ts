import { cameraOf } from '../../controls/camera';
import { realStateOf, realValueOf, statusOf } from '../../controls/real-state';
import { tilesFor } from '../../dashboard/classify';
import type { CapRef, DeviceTileSpec, HeroSpec } from '../../dashboard/types';
import type { Device } from '../../homey/types';
import { parseValueText } from '../../value-text/parse';
import type { ValueText } from '../../value-text/types';

// Whether a title or the hero says whether something is locked, open or in alarm. There is no strip on those to say it
// over what own CSS draws, so they are then drawn the plain way: an open door never looks shut there either.

type GetDevice = (id: string) => Device | undefined;

const isReal = (device: Device | undefined, capabilityId: string | null | undefined): boolean =>
  device !== undefined && capabilityId != null && realValueOf(device, capabilityId) !== null;

/** Whether a device says such a state by itself, as its tile does: of several values the first, or with `state` the line under its name. */
function tells(device: Device, state: boolean): boolean {
  const spec = tilesFor(device)[0] as DeviceTileSpec;
  // on its own tile a camera has no need for the dashboard to say that something moves
  if (spec.kind === 'camera') return isReal(device, cameraOf(device)?.motion?.id);
  if (spec.kind === 'multi') return isReal(device, spec.capabilityIds[0]) || (state && isReal(device, statusOf(device)?.id));
  return realStateOf(spec, device) !== null;
}

/** What a text names; null when it cannot be read, so that the usual words stand in its place. */
function namesIn(value: ValueText | null | undefined): readonly string[] | null {
  const parsed = value ? parseValueText(value.text) : null;
  return parsed?.ok ? parsed.names.map(({ name }) => name) : null;
}

/**
 * Whether a text says such a state, or asks for it in a condition: whichever of its choices is shown now. `counted` are the
 * tiles of which the title of a section says how many are on: a window that is open, or a lock that is, is one of those.
 */
export function textReadsReal(value: ValueText | null | undefined, getDevice: GetDevice, counted: readonly DeviceTileSpec[] = []): boolean {
  const slots = value?.slots ?? {};
  const real = (spec: DeviceTileSpec): boolean => {
    const device = getDevice(spec.deviceId);
    return device !== undefined && realStateOf(spec, device) !== null;
  };
  return (namesIn(value) ?? []).some((name) => {
    if (name === 'on') return counted.some(real);
    // how many tiles of a section are red, which only its title can ask
    if (name === 'alarm') return true;
    const [base, ...rest] = name.split('.') as [string, ...string[]];
    const of = rest.join('.');
    const slot = Object.hasOwn(slots, base) ? slots[base] : undefined;
    const device = slot && getDevice(slot.deviceId);
    if (!device) return false;
    if (of === '' && slot.capabilityId === undefined) return tells(device, false);
    return of === 'state' ? tells(device, true) : isReal(device, of || slot.capabilityId);
  });
}

/**
 * Whether a hero says such a state: with its big number, its line or a text of its own. A box does not count, for the
 * dashboard draws those itself; `withStats` is for where they are drawn with the rest of it.
 */
export function heroReadsReal(hero: HeroSpec, getDevice: GetDevice, withStats = false): boolean {
  const reads = (ref: CapRef | null | undefined): boolean => (ref ? isReal(getDevice(ref.deviceId), ref.capabilityId) : false);
  const [ofName, ofLine] = [hero.nameText, hero.lineText].map(namesIn) as [readonly string[] | null, readonly string[] | null];
  // the line it has by itself is said unless a text took its place that does not ask for it
  const saysLine = ofLine === null || [...ofLine, ...(ofName ?? [])].includes('line');
  return reads(hero.primary) || (saysLine && reads(hero.line)) || textReadsReal(hero.nameText, getDevice) || textReadsReal(hero.lineText, getDevice)
    || (withStats && hero.stats.some((stat) => stat.role !== 'net' && reads(stat.ref)));
}
