import { alarmLabels, statusLabels, type AlarmLabel } from '../../dashboard/status';
import { HOUSE_KINDS, type DeviceTileSpec } from '../../dashboard/types';
import type { Device, Route } from '../../homey/types';
import type { Translate } from '../../i18n/index';
import type { TileSmart } from '../../smart/clock';
import { limitNotes, type LimitNote } from '../../smart/past';
import { dangerOf, tileView } from './tile-view';

export type HeaderChip =
  | { kind: 'route'; route: Route | null; connecting: boolean }
  | { kind: 'alarm'; deviceId: string; text: string }
  | { kind: 'more'; count: number }
  | { kind: 'readonly' }
  | { kind: 'demo' };
/** The label of one alarm, known by its id as long as that alarm goes on. */
export type AlarmChip = Extract<HeaderChip, { kind: 'alarm' }> & { id: string };

const alarmId = (device: Device, capabilityId: string): string => `${device.id}/${capabilityId}`;

/** "‹device› · ‹alarm›", in the header and in a window over the page. */
function alarmChip(label: AlarmLabel, device: Device | undefined, t: Translate): Extract<HeaderChip, { kind: 'alarm' }> {
  const [name, alarm] = label.kind === 'limit' ? [label.name, label.what] : [device?.name ?? '', device?.capabilities[label.capabilityId]?.title ?? label.capabilityId];
  return { kind: 'alarm', deviceId: label.deviceId, text: t('chip.alarm', { device: name, alarm }) };
}

/**
 * The labels in the header: always the connection, then at most three danger alarms as
 * "‹device› · ‹alarm›" and a counter, then "Alleen bekijken" and "Voorbeeld" when they apply.
 */
export function headerChips(
  input: { devices: Device[]; route: Route | null; connecting: boolean; canControl: boolean; demo: boolean; limits?: readonly LimitNote[] },
  t: Translate,
): HeaderChip[] {
  const byId = new Map(input.devices.map((d) => [d.id, d]));
  const chips: HeaderChip[] = statusLabels(input.devices, input.route, t.locale, input.limits).map((label): HeaderChip => {
    if (label.kind === 'route') return { kind: 'route', route: label.route, connecting: input.connecting };
    if (label.kind === 'more') return { kind: 'more', count: label.count };
    return alarmChip(label, byId.get(label.deviceId), t);
  });
  if (!input.canControl) chips.push({ kind: 'readonly' });
  if (input.demo) chips.push({ kind: 'demo' });
  return chips;
}

/** Every alarm there is, in the words of the header, for a window over the page. An empty battery is none there. */
export function alarmChips(devices: Device[], limits: readonly LimitNote[], t: Translate): AlarmChip[] {
  const byId = new Map(devices.map((d) => [d.id, d]));
  const ofDevices = alarmLabels(devices, t.locale, []).flatMap((label): AlarmChip[] => {
    const device = byId.get(label.deviceId);
    if (!device || label.kind !== 'alarm' || device.capabilities[label.capabilityId]?.baseId === 'alarm_battery') return [];
    return [{ ...alarmChip(label, device, t), id: alarmId(device, label.capabilityId) }];
  });
  const ofLimits = limits.flatMap((note) => alarmLabels([], t.locale, [note]).map((label): AlarmChip => ({ ...alarmChip(label, undefined, t), id: note.id })));
  return [...ofDevices, ...ofLimits];
}

/**
 * The ids of the alarms a tile tells of now: it is red, and names one alarm of its device or colours every value past
 * its limit. Another alarm of the same device is not to be seen there.
 */
export function alarmsShown(spec: DeviceTileSpec, device: Device | undefined, smart: TileSmart | undefined, t: Translate): string[] {
  if (!device?.available) return [];
  if (tileView(spec, device, t).state === 'danger') {
    const named = spec.kind === 'generic' ? spec.capabilityId : HOUSE_KINDS.some((kind) => kind === spec.kind) ? dangerOf(device)?.id : undefined;
    return named ? [alarmId(device, named)] : [];
  }
  const past = Object.entries(smart?.levels ?? {}).flatMap(([key, level]) => (level === 'alarm' ? [{ spec, key, level }] : []));
  return limitNotes(past, { [device.id]: device }, t).map((note) => note.id);
}
