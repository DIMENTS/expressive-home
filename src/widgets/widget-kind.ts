import type { Translate } from '../i18n/index';
import { SORT_BADGES } from './permissions';
import { drawsKinds, spanOf, type WidgetFile } from './widget-file';

/** What a widget can be: a tile between the others, a whole dashboard, or what draws the tiles of a kind. */
export type WidgetSort = keyof typeof SORT_BADGES;

/** The columns of a page. One that never takes less and can fill the screen is made for that. */
const WHOLE_WIDTH = 4;

export function sortsOf(widget: WidgetFile): WidgetSort[] {
  if (drawsKinds(widget).length > 0) return ['draws'];
  const { cols: [least], full } = spanOf(widget);
  return [...(full && least >= WHOLE_WIDTH ? [] : ['tile'] as const), ...(full ? ['full'] as const : [])];
}

/** The most kinds of tile that are named on a card. */
const NAMED = 3;

/** What a widget is, for its card. */
export function sortBadges(widget: WidgetFile, t: Translate): string[] {
  const names = drawsKinds(widget).map((kind) => { const name = t(`css.kind.${kind}`); return name.charAt(0).toLowerCase() + name.slice(1); });
  const kinds = [names.slice(0, NAMED).join(', '), ...(names.length > NAMED ? [t('chip.more', { n: names.length - NAMED })] : [])].join(' ');
  return sortsOf(widget).map((sort) => t(SORT_BADGES[sort], { kinds }));
}

/** The first version of the dashboard that knows a widget. */
export type WidgetMinimumApp = '1.1.0' | '1.9.0';
export const widgetMinimumApp = (widget: WidgetFile): WidgetMinimumApp => (widget.version === 2 ? '1.9.0' : '1.1.0');
