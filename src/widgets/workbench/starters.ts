import emptyFile from '../../../docs/widgets/empty.widget.json';
import fullFile from '../../../docs/widgets/full-panel.widget.json';
import listFile from '../../../docs/widgets/list.widget.json';
import deviceFile from '../../../docs/widgets/one-device.widget.json';
import roomFile from '../../../docs/widgets/room-card.widget.json';
import { parseWidgetFile, type WidgetFile } from '../widget-file';

// What somebody can begin with: the examples of the manual themselves, so that the two never differ. Only who makes a widget
// needs them, so nothing but the workbench may bring this file along.

export type StarterId = 'empty' | 'one-device' | 'room' | 'list' | 'full';
export interface Starter { id: StarterId; widget: WidgetFile }

const FILES: readonly (readonly [StarterId, unknown])[] = [['empty', emptyFile], ['one-device', deviceFile], ['room', roomFile], ['list', listFile], ['full', fullFile]];

/** From nothing to a whole dashboard. */
export const STARTERS: readonly Starter[] = FILES.flatMap(([id, file]) => {
  const parsed = parseWidgetFile(file);
  return parsed.ok ? [{ id, widget: parsed.widget }] : [];
});
