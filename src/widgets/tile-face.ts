import type { TileSpec } from '../dashboard/types';
import { WIDGET_USE } from '../templates/ids';
import type { TileTemplate } from '../templates/types';
import { drawsKinds, spanOf, type WidgetFile } from './widget-file';
import type { Faces } from './widget-library';

// Who draws a tile: what was chosen for the tile itself goes first, then the widget the house has for its kind, then the
// theme. A widget that cannot draw it leaves it to the theme too, never to another widget.

/**
 * Why a widget that was chosen does not draw the tile: the tile has to say itself how something really is; the page is in
 * safe mode, this device shows high contrast, or widgets draw no tiles on it; or the widget is gone, draws no such kind, is
 * not made for this size, or got stuck here too often.
 */
export type FaceWhy = 'cannot' | 'safe' | 'contrast' | 'held' | 'missing' | 'kind' | 'size' | 'off';

/** `own`: what was chosen for the tile; `size`: as it stands there now; `can`: whether it may be drawn in another way at all. */
export interface FaceQuestion {
  kind: TileSpec['kind']; own: TileTemplate | undefined; faces: Faces; widgets: readonly WidgetFile[];
  size: { cols: number; rows: number }; panel: boolean;
  can: boolean; safe: boolean; contrast: boolean; held: boolean;
  off(id: string): boolean;
}
/** `own`: a template or the plain tile, chosen for the tile. `asked`: who chose the widget, `id`. */
export type FaceAnswer =
  | { by: 'widget'; widget: WidgetFile; asked: 'tile' | 'house' }
  | { by: 'theme'; asked?: 'tile' | 'house'; id?: string; why?: FaceWhy }
  | { by: 'own' };

/** The id of the widget that a tile names in the place of a template; null when it is a template. */
export const widgetOfUse = (use: string): string | null => (use.startsWith(WIDGET_USE) ? use.slice(WIDGET_USE.length) : null);

const within = ([least, most]: readonly [number, number], size: number): boolean => size >= least && size <= most;

function fits(widget: WidgetFile, { cols, rows }: FaceQuestion['size'], inPanel: boolean): boolean {
  const span = spanOf(widget);
  return within(span.cols, cols) && within(span.rows, rows) && (!inPanel || span.panel);
}

export function faceOf(question: FaceQuestion): FaceAnswer {
  const { kind, own, faces, widgets, size, panel } = question;
  if (kind === 'camera' || kind === 'widget') return { by: 'theme' };
  const ofTile = own && own.use !== false ? widgetOfUse(own.use) : null;
  if (own && ofTile === null) return { by: 'own' };
  const id = ofTile ?? faces[kind];
  if (id === undefined) return { by: 'theme' };

  const asked = ofTile === null ? 'house' : 'tile';
  const not = (why: FaceWhy): FaceAnswer => ({ by: 'theme', asked, id, why });
  if (!question.can) return not('cannot');
  // on the safe page nothing is known of the widgets, so this goes before whether it is there
  if (question.safe) return not('safe');
  if (question.contrast) return not('contrast');
  if (question.held) return not('held');
  const widget = widgets.find((one) => one.id === id);
  if (!widget) return not('missing');
  if (!drawsKinds(widget).includes(kind)) return not('kind');
  if (!fits(widget, size, panel)) return not('size');
  return question.off(id) ? not('off') : { by: 'widget', widget, asked };
}
