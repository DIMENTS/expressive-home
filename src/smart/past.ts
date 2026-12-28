import type { Translate } from '../i18n';
import type { PastLimit } from './clock';
import { limitWords } from './limit-view';
import type { Level } from './limits';
import type { Devices } from './rules';

/**
 * A value past a limit, told once however many tiles show it: by the name of the first tile, what it is past ("boven
 * −12 °C", with the value in front of it on a tile of three values), and in full with the value ("Temperatuur boven
 * −12 °C").
 */
export interface LimitNote { id: string; deviceId: string; level: Level; name: string; what: string; full: string }

/** One note per value, in the order of the tiles, the worst colour of the tiles that show it; none for a device that is gone. */
export function limitNotes(past: readonly PastLimit[], devices: Devices, t: Translate): LimitNote[] {
  const notes = new Map<string, LimitNote>();
  for (const { spec, key, level } of past) {
    const device = Object.hasOwn(devices, spec.deviceId) ? devices[spec.deviceId] : undefined;
    const words = device ? limitWords(spec, device, key, level, t) : null;
    if (!device || !words) continue;
    const id = `limit:${spec.deviceId}/${key}`;
    const was = notes.get(id);
    if (was && (was.level === 'alarm' || level === 'warn')) continue;
    const full = t('smart.limit.note', { what: words.title, past: words.past });
    notes.set(id, {
      id, deviceId: spec.deviceId, level, name: was?.name ?? (spec.label?.trim() || device.name.trim() || t('tile.unnamed')),
      what: spec.kind === 'multi' ? full : words.past, full,
    });
  }
  return [...notes.values()];
}
