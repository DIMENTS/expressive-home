import { looksLikeAlarm } from '../theme/css/fake-alarm';
import type { StoredFile } from './types';

// Which files may not lie on a tile. Whoever draws a dashboard for someone else could make an ordinary tile look like one
// that gives an alarm. Where the files are kept no theme is known, and none is needed: danger has reds of its own in each.

/**
 * The reds of an alarm in the normal contrast, of its tile and of the icon on it: by day, and at night. With more contrast
 * only those of the tile: what its icon has then is nearly white or black.
 */
export const ALARMS: readonly Readonly<Record<string, string>>[] = [
  { '--tile-alert-bg': '#ffdad6', '--tile-icon-alert-bg': '#ba1a1a' },
  { '--tile-alert-bg': '#93000a', '--tile-icon-alert-bg': '#ffb4ab' },
  ...['#cf2c27', '#ff5449', '#98000a', '#ffaea4'].map((red) => ({ '--tile-alert-bg': red })),
];

/** Whether a file is an icon from someone else: on a lock that could be drawn as an open one there is none of those. */
export const iconOfOther = ({ kind, from }: StoredFile): boolean => kind === 'icon' && from === 'package';

/** The colours of a line never change, and a list is asked for much more often than a file comes in. */
const known = new WeakMap<StoredFile, boolean>();

/** Whether a file came from someone else and is mostly the red of an alarm. */
export function keptOffTiles(file: StoredFile): boolean {
  if (file.from !== 'package') return false;
  const before = known.get(file);
  if (before !== undefined) return before;
  const { colours, average } = file;
  const own = { ...(colours ? { colours } : {}), ...(average === undefined ? {} : { average }) };
  const kept = ALARMS.some((tokens) => looksLikeAlarm(own, tokens));
  known.set(file, kept);
  return kept;
}
