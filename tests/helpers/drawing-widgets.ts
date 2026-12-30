import type { TemplateKind } from '../../src/templates/types';
import { parseWidgetFile, type WidgetFile } from '../../src/widgets/widget-file';

/** An own widget that draws the tiles of some kinds, also while this version takes none in. */
export function drawing(id: string, name: string, kinds: readonly TemplateKind[], more: Record<string, unknown> = {}): WidgetFile {
  const parsed = parseWidgetFile({ format: 'expressive-home-widget', version: 2, id, name, widgetVersion: '1.2', permissions: [], sizes: { cols: [1, 2], rows: [1, 2] }, css: '', draws: { kinds }, html: '<i></i>', js: 'Homey.ready();', ...more }, { draws: true });
  if (!parsed.ok) throw new Error(parsed.reason);
  return parsed.widget;
}
