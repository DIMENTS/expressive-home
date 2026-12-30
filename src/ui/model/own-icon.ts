import { ALARMS } from '../../files/no-tile';
import type { SeenFile } from '../../files/types';
import type { MessageKey } from '../../i18n';
import { looksLikeAlarm } from '../../theme/css/fake-alarm';
import type { FilesContext } from '../app/context';
import type { IconName } from '../icons/icons';
import { ofOther } from './tile-icon';

/**
 * Why an icon of the files may not stand on a tile; null when it may. `real`: a real state is said there, as on a lock.
 * The one rule is that of `tileIcon()`, which passes such a file over; this says it to whoever chooses.
 */
export function whyNotIcon(file: SeenFile, real: boolean): MessageKey | null {
  if (file.noTile) return 'template.iconOther';
  return real && ofOther(file) ? 'tileSettings.iconFileOther' : null;
}

/** What has to be said of the icon `ref` that was chosen, found as `file`; nothing while it is not known what the house has. */
export function aboutIcon(files: FilesContext, ref: string, file: SeenFile | undefined, colours: boolean, real: boolean): { icon: IconName; text: MessageKey } | null {
  if (!file) return files.source.why() === null ? { icon: 'info', text: 'tileSettings.iconFileMissing' } : null;
  if (file.lost) return { icon: 'info', text: `files.lost.${file.lost}` };
  const no = whyNotIcon(file, real);
  if (no) return { icon: 'warning', text: no };
  // it is there, and still nothing finds it
  if (!files.find(ref, 'icon')) return { icon: 'info', text: 'tileSettings.iconFileSafe' };
  return colours && !real && ALARMS.some((tokens) => looksLikeAlarm(file, tokens)) ? { icon: 'warning', text: 'style.iconAlarm' } : null;
}
