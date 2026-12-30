import type { Translate } from '../../i18n/index';
import { OVERVIEW_ID, type DashboardLayout } from '../../layout/types';
import type { IconName } from '../icons/icons';
import { isLibraryIcon } from '../icons/library';

/** The name of a dashboard: the owner's own, otherwise that of the app in the language of the app. */
export function boardTitle(board: DashboardLayout, t: Translate): string {
  return board.name ?? t(board.id === OVERVIEW_ID ? 'nav.overview' : 'board.defaultName');
}

/** The names that somebody gave to dashboards; one that the app gives of itself stands in any text and is none. */
export function ownBoardNames(boards: readonly DashboardLayout[], t: Translate): string[] {
  const ordinary = [t('nav.overview'), t('board.defaultName')].map((name) => name.toLowerCase());
  return boards.flatMap(({ name }) => (name !== null && !ordinary.includes(name.trim().toLowerCase()) ? [name] : []));
}

/** The icon of a dashboard: the owner's own when the app has it. */
export function boardIconOf(board: DashboardLayout): IconName {
  return board.icon !== null && isLibraryIcon(board.icon) ? board.icon : 'dashboard';
}
