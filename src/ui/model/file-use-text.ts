import type { FileUse } from '../../files/uses';
import type { Translate } from '../../i18n';

/** At the start of a line. */
const first = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
/** A tile and a widget begin with a name that somebody chose, which stays as it is written; every other place begins with a word of the app. */
export const isNamed = ({ what, part }: FileUse): boolean => (what === 'tile' && !part) || what === 'widget';
/** One place where a file is used. */
export function useText(use: FileUse, t: Translate): string {
  if (use.what !== 'theme') return isNamed(use) ? use.name : first(use.name);
  if (use.part) return first(t(`files.use.${use.part}`, { name: use.name || t('files.use.noName') }));
  return use.name === '' ? t('theme.unnamed') : t('files.inTheme', { name: use.name });
}
