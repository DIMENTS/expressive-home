// @vitest-environment happy-dom
import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { ICON_NAMES } from '../../../src/ui/icons/icons';
import { permissionsOf } from '../../../src/widgets/permissions';
import { parseWidgetFile, spanOf, toWidgetFileText } from '../../../src/widgets/widget-file';
import { problemsOf } from '../../../src/widgets/workbench/problems';
import { STARTERS, type StarterId } from '../../../src/widgets/workbench/starters';
import { newWork, openWork, parsedWork } from '../../../src/widgets/workbench/work';
import { widgetAt } from '../../helpers/widget-in-frame';
import { asksWhatItUses } from '../../helpers/widget-uses';

// What somebody can begin with in the workbench: the examples of the manual, as they are.

const FILES: Record<StarterId, string> = { empty: 'empty', 'one-device': 'one-device', room: 'room-card', list: 'list', full: 'full-panel' };
const IDS = Object.keys(FILES) as StarterId[];
const fileOf = (id: StarterId): string => `docs/widgets/${FILES[id]}.widget.json`;
const starter = (id: StarterId) => STARTERS.find((one) => one.id === id)!.widget;

test('there are five, from nothing to a whole dashboard, and each is the example of the manual', () => {
  expect(STARTERS.map(({ id }) => id)).toEqual(['empty', 'one-device', 'room', 'list', 'full']);
  for (const { id, widget } of STARTERS) expect(widget, id).toEqual(widgetAt(fileOf(id)));
});

test.each(IDS)('%s is a file of version 2 in both languages, small, with nothing to say of it', (id) => {
  const widget = starter(id);
  expect(widget.version).toBe(2);
  expect(ICON_NAMES).toContain(widget.icon);
  for (const text of [widget.name, widget.description, ...widget.settings.map(({ title }) => title)]) expect(Object.keys(text).sort()).toEqual(['en', 'nl']);
  expect(Object.keys(widget.texts['nl'] ?? {}).sort()).toEqual(Object.keys(widget.texts['en'] ?? {}).sort());
  expect(readFileSync(fileOf(id)).length).toBeLessThan(14_000);
  for (const work of [openWork(widget, 'house'), newWork(widget, [], 'nl')]) {
    expect(problemsOf({ work, faults: [], ready: true })).toEqual([]);
    expect(parsedWork(work).ok).toBe(true);
  }
});

test.each(IDS)('%s asks for what it uses and for nothing else', (id) => asksWhatItUses(starter(id)));

test('the empty one wants nothing, the one of a device controls it, and the whole dashboard goes by the room there is', () => {
  expect([...permissionsOf(starter('empty'))]).toEqual([]);
  expect(starter('empty').settings).toEqual([]);
  expect(permissionsOf(starter('one-device'))).toContain('control');
  expect(starter('one-device').js).toContain('Homey.devices.setCapabilityValue(');
  expect(STARTERS.filter(({ widget }) => spanOf(widget).full).map(({ id }) => id)).toEqual(['full']);
  for (const word of ['Homey.insets()', "Homey.on('insets'", "Homey.on('visibility'"]) expect(starter('full').js).toContain(word);
});

test('beginning with one leaves it as it is', () => {
  const before = toWidgetFileText(starter('empty'));
  const work = newWork(starter('empty'), ['my-widget'], 'en');
  expect(work.raw['id']).toBe('my-widget-2');
  expect(toWidgetFileText(starter('empty'))).toBe(before);
  expect(parseWidgetFile(JSON.parse(before))).toEqual({ ok: true, widget: starter('empty') });
});
