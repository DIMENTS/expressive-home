import type { Translate } from '../../i18n';
import type { Album } from '../../layout/types';

/** What an album is called; it can be without a name of its own. */
export const albumName = (album: Album, t: Translate): string => album.name || t('album.new');
