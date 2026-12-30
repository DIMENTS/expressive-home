import { iconFilesIn } from '../../files/layout-uses';
import { createFileLookup } from '../../files/resolve';
import type { FileSource } from '../../files/source';
import type { FileKind } from '../../files/types';
import type { Translate } from '../../i18n';
import { photosIn } from '../../layout/photos';
import type { HubLayout } from '../../layout/types';

/**
 * How many photos and how many icons a layout names that are not in the files, or are lost there, as sentences; '' when all of
 * them are there, and for as long as this page cannot say what there is.
 */
export function missingText(layout: HubLayout, source: FileSource, t: Translate): string {
  if (source.why() !== null) return '';
  // the safe look shows none of them, and still they are there
  const find = createFileLookup(source);
  const missing = (files: readonly { file: string }[], kind: FileKind): number => new Set(files.map(({ file }) => file).filter((file) => !find(file, kind))).size;
  const said = ([['photosMissing', missing(photosIn(layout), 'photo')], ['iconsMissing', missing(iconFilesIn(layout), 'icon')]] as const)
    .map(([key, n]) => (n === 0 ? '' : n === 1 ? t(`settings.${key}.one`) : t(`settings.${key}.other`, { n })));
  return said.filter(Boolean).join(' ');
}
