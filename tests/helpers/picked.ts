import type { WidgetSettingValue } from '../../src/dashboard/types';
import { pickedValue, type PickedType } from '../../src/widgets/picked';
import type { WidgetFile } from '../../src/widgets/widget-file';

const WORDS: readonly string[] = ['class', 'board', 'asset'] satisfies PickedType[];

/** What a test says was chosen, as the window of a widget keeps it. */
export const asPicked = (widget: WidgetFile, chosen: Record<string, WidgetSettingValue>): Record<string, WidgetSettingValue> => Object.fromEntries(Object.entries(chosen).map(([id, value]) => {
  const type = widget.settings.find((setting) => setting.id === id)?.type;
  return [id, typeof value === 'string' && type !== undefined && WORDS.includes(type) ? pickedValue(type as PickedType, value) : value];
}));
