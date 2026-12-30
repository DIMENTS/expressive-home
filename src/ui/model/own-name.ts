import type { Language } from '../../i18n';
import type { OwnLookup } from '../../widgets/catalog';
import { widgetText, type WidgetFile } from '../../widgets/widget-file';
import { ownWidgetId } from '../../widgets/widget-ref';

/** What the files of the own widgets of a house call them, for widgetName: nothing for a widget that is not among them. */
export const ownNames = (own: readonly WidgetFile[] | undefined, language: Language): OwnLookup => (ref) => {
  const id = ownWidgetId(ref);
  const widget = id === null ? undefined : own?.find((one) => one.id === id);
  return widget && (widgetText(widget.name, language) || undefined);
};
