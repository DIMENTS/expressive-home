import type { Device, Route } from '../homey/types';
import { dangerAlarms } from '../recognition/recognize';
import type { LimitNote } from '../smart/past';

export type StatusLabel =
  | { kind: 'route'; route: Route | null }
  | { kind: 'alarm'; deviceId: string; capabilityId: string }
  /** An alarm of a limit the owner chose on a tile. */
  | { kind: 'limit'; deviceId: string; name: string; what: string }
  | { kind: 'more'; count: number };

const MAX_ALARM_LABELS = 3;

/**
 * The header labels: the connection route first, then up to three active danger alarms (of devices, then of limits;
 * attention of a limit is no alarm), then a count of the rest.
 */
export function statusLabels(devices: Device[], route: Route | null, locale = 'nl', limits: readonly LimitNote[] = []): StatusLabel[] {
  const alarms: StatusLabel[] = [...devices]
    .sort((a, b) => a.name.localeCompare(b.name, locale))
    .flatMap((device) => dangerAlarms(device).map((c): StatusLabel => ({ kind: 'alarm', deviceId: device.id, capabilityId: c.id })));
  for (const note of limits) if (note.level === 'alarm') alarms.push({ kind: 'limit', deviceId: note.deviceId, name: note.name, what: note.what });
  const shown = alarms.slice(0, MAX_ALARM_LABELS);
  const rest = alarms.length - shown.length;
  return [
    { kind: 'route', route },
    ...shown,
    ...(rest > 0 ? [{ kind: 'more', count: rest } as StatusLabel] : []),
  ];
}
