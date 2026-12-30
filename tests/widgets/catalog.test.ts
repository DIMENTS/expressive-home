import { expect, test } from 'vitest';
import { t } from '../../src/i18n';
import { BUILT_IN_WIDGETS, builtInWidget, widgetIcon, widgetName } from '../../src/widgets/catalog';
import { ICONS } from '../../src/ui/icons/icons';
import type { WidgetTileSpec } from '../../src/dashboard/types';

const spec = (widget: string, settings: WidgetTileSpec['settings'] = {}): WidgetTileSpec => ({ kind: 'widget', id: 't-1', size: 'single', widget, settings });

test('the app has a clock, a note, a link, a gauge, a countdown, a group button, the weather, the energy and the calendar', () => {
  expect(BUILT_IN_WIDGETS.map((w) => w.id).slice(0, 9)).toEqual(['clock', 'note', 'board', 'gauge', 'countdown', 'group', 'weather', 'energy', 'calendar']);
  expect(builtInWidget('clock')?.icon).toBe('schedule');
  expect(builtInWidget('own:x')).toBeUndefined();
});

test('a widget is called by its own name, else by its title, else by its kind', () => {
  expect(widgetName(spec('clock'), t)).toBe('Klok');
  expect(widgetName(spec('note', { title: 'Boodschappen' }), t)).toBe('Boodschappen');
  expect(widgetName({ ...spec('note', { title: 'Boodschappen' }), label: 'Lijst' }, t)).toBe('Lijst');
  expect(widgetName(spec('own:gauge'), t, () => 'Meter')).toBe('Meter');
  expect(widgetName(spec('own:gone'), t)).toBe('Widget');
});

test('every widget has an icon', () => {
  expect(widgetIcon(spec('note'))).toBe('sticky_note_2');
  expect(widgetIcon(spec('board'))).toBe('arrow_forward');
  expect(widgetIcon(spec('own:x'), () => 'schedule')).toBe('schedule');
  expect(widgetIcon(spec('own:x'), () => 'not-an-icon')).toBe('widgets');
});

test('the weather and the energy are widgets of the app, wide first, and need nothing before they work', async () => {
  const { builtInSettings, wantsSettings } = await import('../../src/widgets/settings');
  const { isWidgetRef } = await import('../../src/widgets/widget-ref');
  const { createTranslate } = await import('../../src/i18n');
  const t = createTranslate('nl');
  expect(builtInWidget('weather')).toMatchObject({ icon: 'partly_cloudy_day', name: 'widget.weather', sizes: ['wide', 'single'] });
  expect(builtInWidget('energy')).toMatchObject({ icon: 'bolt', name: 'widget.energy', sizes: ['wide', 'single'] });
  expect([isWidgetRef('weather'), isWidgetRef('energy')]).toEqual([true, true]);
  expect([wantsSettings('weather'), wantsSettings('energy')]).toEqual([false, false]);
  expect(builtInSettings('weather', t)).toEqual([{ id: 'days', type: 'checkbox', title: 'Ook de komende dagen (breed)', default: false }]);
  expect(builtInSettings('energy', t)).toEqual([
    { id: 'period', type: 'dropdown', title: 'Periode', default: 'day', values: [{ id: 'day', title: 'Vandaag' }, { id: 'week', title: 'Deze week' }, { id: 'month', title: 'Deze maand' }] },
    { id: 'devices', type: 'checkbox', title: 'Ook per apparaat (breed)', default: false },
  ]);
});

test('after the calendar come moods, Logic, maintenance, who is home, the timeline and the chart, each with a name, an icon and words about it, and last the list', async () => {
  const { wantsSettings } = await import('../../src/widgets/settings');
  const { isWidgetRef } = await import('../../src/widgets/widget-ref');
  expect(BUILT_IN_WIDGETS.map((w) => w.id).slice(9)).toEqual(['mood', 'logic', 'care', 'people', 'timeline', 'chart', 'list']);
  expect(['mood', 'logic', 'care', 'people', 'timeline', 'chart'].map((id) => builtInWidget(id)?.icon)).toEqual(['palette', 'tune', 'battery_alert', 'group', 'notifications', 'show_chart']);
  expect(['mood', 'logic', 'care', 'people', 'timeline', 'chart'].map((id) => widgetName(spec(id), t))).toEqual(['Moods', 'Logic', 'Onderhoud', 'Wie is thuis', 'Tijdlijn', 'Grafiek']);
  for (const id of ['mood', 'logic', 'care', 'people', 'timeline', 'chart']) {
    expect(isWidgetRef(id)).toBe(true);
    expect(t(builtInWidget(id)!.about)).not.toBe('');
  }
  // moods, Logic and the chart ask what to show when they are put down; the rest are fine as they are
  expect(['mood', 'logic', 'care', 'people', 'timeline', 'chart'].map(wantsSettings)).toEqual([true, true, false, false, false, true]);
  expect(builtInWidget('mood')!.sizes[0]).toBe('wide');
  expect(builtInWidget('timeline')!.sizes[0]).toBe('wide');
  expect(builtInWidget('chart')!.sizes[0]).toBe('wide');
});

test('a list is called by its title, else List, and has an icon of its own', async () => {
  const { createTranslate } = await import('../../src/i18n');
  expect(builtInWidget('list')).toEqual({ id: 'list', icon: 'checklist', name: 'widget.list', about: 'widget.listAbout', sizes: ['wide', 'single'] });
  expect(widgetName(spec('list', { title: ' Boodschappen ' }), t)).toBe('Boodschappen');
  expect(widgetName({ ...spec('list', { title: 'Boodschappen' }), label: 'Winkel' }, t)).toBe('Winkel');
  expect([widgetName(spec('list'), t), widgetName(spec('list', { title: ' ' }), t), widgetName(spec('list'), createTranslate('en'))]).toEqual(['Lijstje', 'Lijstje', 'List']);
  expect(widgetIcon(spec('list'))).toBe('checklist');
  expect(ICONS).toHaveProperty('checklist');
});

test('a list has a name, which list it is, and whether it can be updated away from home', async () => {
  const [{ builtInSettings }, { createTranslate }] = await Promise.all([import('../../src/widgets/settings'), import('../../src/i18n')]);
  expect(builtInSettings('list', t)).toEqual([
    { id: 'title', type: 'text', title: 'Naam van de lijst', default: '' },
    { id: 'store', type: 'store', title: 'Welke lijst' },
    { id: 'storeAway', type: 'storeAway', title: 'Onderweg ook bijwerken', help: expect.stringContaining('afvinken en toevoegen') },
  ]);
  expect(builtInSettings('list', createTranslate('en')).map(({ title }) => title)).toEqual(['Name of the list', 'Which list', 'Update when away too']);
});
